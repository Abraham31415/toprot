import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
const state: {
  user: { id: string } | null; doc: Row | null; chunks: Row[]; access: { ok: boolean; error?: string };
  row: Row | null; rows: Row[]; inserted: Row[]; updated: Row[]; updateMatches: number; insertError: { code: string } | null;
} = { user: null, doc: null, chunks: [], access: { ok: true }, row: null, rows: [], inserted: [], updated: [], updateMatches: 1, insertError: null };

/** A query builder whose filters are ignored and whose result is decided by the test state. */
function query(result: () => unknown) {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order", "in", "not", "limit"]) q[m] = () => q;
  q.maybeSingle = async () => result();
  q.then = (r: (v: unknown) => unknown) => Promise.resolve(result()).then(r);
  return q;
}

const evidenceDb = {
  from: () => ({
    select: (cols: string) => query(() => (cols === "display_order" ? { data: state.rows, error: null } : { data: state.row, error: null })),
    insert: async (row: Row) => { if (state.insertError) { const e = state.insertError; state.insertError = null; return { error: e }; } state.inserted.push(row); return { error: null }; },
    update: (row: Row) => { state.updated.push(row); return query(() => ({ data: Array.from({ length: state.updateMatches }, () => ({ id: "ev1" })), error: null })); },
  }),
};

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user } }) },
    from: (table: string) => ({ select: () => query(() => (
      table === "pdf_documents" ? { data: state.doc, error: null }
      // The PDF's filings (lib/pdf/filing.ts): here, the one project in state.doc.
      : table === "pdf_document_projects" ? { data: state.doc?.study_id ? [{ document_id: state.doc.id, study_id: state.doc.study_id, reference_id: state.doc.reference_id, shared_with_project: false }] : [], error: null }
      : { data: state.chunks, error: null })) }),
  }),
}));
vi.mock("@/lib/collab/access", () => ({
  requireProject: async () => (state.access.ok ? { ok: true, supabase: evidenceDb, userId: "u1", role: "owner", canWrite: true, isOwner: true } : { ok: false, error: state.access.error, status: 403 }),
}));

import { sendToEvidence } from "../evidence-actions";

const DOC = "11111111-1111-4111-8111-111111111111";
const PAGE_TEXT = "Among 300 infants screened, the prevalence of retinopathy of prematurity was 18% (95% CI 14–23).";

beforeEach(() => {
  state.user = { id: "u1" };
  state.doc = { id: DOC, study_id: "22222222-2222-4222-8222-222222222222", reference_id: "33333333-3333-4333-8333-333333333333" };
  state.chunks = [{ text: PAGE_TEXT, ocr: false }];
  state.access = { ok: true };
  state.row = null; state.rows = []; state.inserted = []; state.updated = []; state.updateMatches = 1; state.insertError = null;
});

describe("sendToEvidence", () => {
  it("creates the reference's evidence row with the document's own words and the PDF page", async () => {
    state.rows = [{ display_order: 3 }];
    const r = await sendToEvidence(DOC, { page: 4, quote: "the prevalence of retinopathy of prematurity was 18% (95% CI 14-23)", note: "Main outcome", column: "findings" });
    expect(r).toEqual({ ok: true, column: "Main findings", studyId: state.doc!.study_id });
    expect(state.inserted[0]).toMatchObject({
      reference_id: state.doc!.reference_id, display_order: 4, updated_by: "u1",
      cells: { findings: '"the prevalence of retinopathy of prematurity was 18% (95% CI 14–23)" (PDF page 4)\nNote: Main outcome' },
    });
  });
  it("appends to an existing row, keeps the other columns and checks nobody saved in between", async () => {
    state.row = { id: "ev1", cells: { design: "Cohort", findings: "Earlier note" }, updated_at: "2026-12-01T00:00:00Z" };
    const r = await sendToEvidence(DOC, { page: 4, quote: "Among 300 infants screened", column: "findings" });
    expect(r.ok).toBe(true);
    expect(state.updated[0].cells).toEqual({ design: "Cohort", findings: 'Earlier note\n\n"Among 300 infants screened" (PDF page 4)' });
  });
  it("marks text that came from OCR", async () => {
    state.chunks = [{ text: PAGE_TEXT, ocr: true }];
    await sendToEvidence(DOC, { page: 2, quote: "Among 300 infants screened", column: "notes" });
    expect((state.inserted[0].cells as Row).notes).toContain("OCR text: check against the page");
  });
  it("refuses a passage that is not on that page, and writes nothing", async () => {
    const r = await sendToEvidence(DOC, { page: 4, quote: "the incidence of retinopathy was 40%", column: "findings" });
    expect(r).toEqual({ ok: false, error: "That passage was not found in the text of PDF page 4, so it was not added." });
    expect(state.inserted).toHaveLength(0);
  });
  it("needs a PDF linked to a reference, write access, a signed-in user and a real column", async () => {
    state.doc = { ...state.doc, reference_id: null };
    expect(await sendToEvidence(DOC, { page: 1, quote: "Among 300 infants screened", column: "findings" })).toMatchObject({ ok: false, error: expect.stringMatching(/File this PDF under a project/) });
    state.doc = { ...state.doc, reference_id: "33333333-3333-4333-8333-333333333333" };
    state.access = { ok: false, error: "You have read-only access to this project." };
    expect(await sendToEvidence(DOC, { page: 1, quote: "Among 300 infants screened", column: "findings" })).toEqual({ ok: false, error: "You have read-only access to this project." });
    state.access = { ok: true };
    expect(await sendToEvidence(DOC, { page: 1, quote: "Among 300 infants screened", column: "summary" })).toEqual({ ok: false, error: "Invalid request." });
    expect(await sendToEvidence("not-a-uuid", { page: 1, quote: "Among 300 infants screened", column: "findings" })).toEqual({ ok: false, error: "Invalid request." });
    state.user = null;
    expect(await sendToEvidence(DOC, { page: 1, quote: "Among 300 infants screened", column: "findings" })).toEqual({ ok: false, error: "Sign in to continue." });
    expect(state.inserted).toHaveLength(0);
  });
  it("does not add the same passage twice, and refuses a cell that would overflow", async () => {
    state.row = { id: "ev1", cells: { findings: '"Among 300 infants screened" (PDF page 4)' }, updated_at: "t" };
    expect((await sendToEvidence(DOC, { page: 4, quote: "Among 300 infants screened", column: "findings" })).ok).toBe(true);
    expect(state.updated).toHaveLength(0);
    state.row = { id: "ev1", cells: { findings: "x".repeat(3990) }, updated_at: "t" };
    expect(await sendToEvidence(DOC, { page: 4, quote: "Among 300 infants screened", column: "findings" })).toMatchObject({ ok: false, error: expect.stringMatching(/full/) });
  });
  it("gives up with a clear message when someone else keeps saving the row", async () => {
    state.row = { id: "ev1", cells: {}, updated_at: "t" };
    state.updateMatches = 0;
    expect(await sendToEvidence(DOC, { page: 4, quote: "Among 300 infants screened", column: "findings" })).toMatchObject({ ok: false, error: expect.stringMatching(/Someone else/) });
    expect(state.updated).toHaveLength(2);
  });
});
