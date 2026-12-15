import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
const state: { user: { id: string } | null; docs: Row[]; chunks: Row[]; inserted: Row[]; insertError: { message: string } | null; filters: string[] } =
  { user: null, docs: [], chunks: [], inserted: [], insertError: null, filters: [] };

function query(result: () => unknown) {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "order", "limit", "not"]) q[m] = () => q;
  q.eq = (c: string, v: unknown) => { state.filters.push(`${c}=${v}`); return q; };
  q.in = (c: string, v: unknown[]) => { state.filters.push(`${c} in ${v.join("|")}`); return q; };
  q.maybeSingle = async () => result();
  q.then = (r: (v: unknown) => unknown) => Promise.resolve(result()).then(r);
  return q;
}

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user } }) },
    from: (table: string) => ({ select: () => query(() => (table === "pdf_documents" ? { data: state.docs, error: null } : { data: state.chunks, error: null })) }),
  }),
}));
vi.mock("@/lib/pdf/store", () => ({
  adminDb: () => ({
    from: () => ({
      insert: (row: Row) => ({ select: () => ({ single: async () => {
        if (state.insertError) return { data: null, error: state.insertError };
        state.inserted.push(row); return { data: { id: "note-1" }, error: null };
      } }) }),
    }),
  }),
}));

import { saveAiNote } from "../notes-actions";
import { COMPARE_FIELDS, NOT_STATED, type AskResult, type VerifiedPaper } from "@/lib/pdf/qa";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const result: AskResult = {
  found: true, note: null,
  points: [
    { statement: "Prevalence was 18%.", status: "verified", quote: "prevalence of retinopathy of prematurity was 18%", documentId: A, title: "t", page: 3, numbersNotInQuote: [] },
    { statement: "Invented.", status: "verified", quote: "a sentence that is not in the paper", documentId: A, title: "t", page: 3, numbersNotInQuote: [] },
  ],
  sources: [],
};

beforeEach(() => {
  state.user = { id: "u1" };
  state.docs = [{ id: A, title: "Stored title" }];
  state.chunks = [{ document_id: A, page: 3, idx: 0, text: "Among 300 infants, the prevalence of retinopathy of prematurity was 18%.", ocr: false }];
  state.inserted = []; state.insertError = null; state.filters = [];
});

describe("saveAiNote", () => {
  it("needs a signed-in user", async () => {
    state.user = null;
    expect(await saveAiNote({ kind: "answer", question: "q", result })).toEqual({ error: "Sign in to continue." });
  });

  it("checks quotes again, stores only what is on the page, and reports what was downgraded", async () => {
    const r = await saveAiNote({ kind: "answer", question: "  What was the prevalence?  ", result });
    expect(r).toEqual({ id: "note-1", downgraded: 1 });
    const row = state.inserted[0] as { owner_id: string; kind: string; title: string; question: string; document_ids: string[]; content: AskResult };
    expect(row).toMatchObject({ owner_id: "u1", kind: "answer", title: "What was the prevalence?", question: "What was the prevalence?", document_ids: [A] });
    expect(row.content.points.map((p) => p.status)).toEqual(["verified", "unverified"]);
    expect(row.content.points[0].title).toBe("Stored title");
    expect(row.content.points[1].quote).toBeUndefined();
  });

  it("downgrades every quote from a PDF the user cannot read", async () => {
    state.docs = []; state.chunks = [];
    const r = await saveAiNote({ kind: "answer", question: "q?", result });
    expect(r).toEqual({ id: "note-1", downgraded: 2 });
  });

  it("refuses malformed content and the wrong kind", async () => {
    expect(await saveAiNote({ kind: "answer", question: "q", result: { ...result, points: "x" } as unknown as AskResult })).toHaveProperty("error");
    expect(await saveAiNote({ kind: "comparison", papers: [] })).toHaveProperty("error");
    expect(await saveAiNote({ kind: "nope" } as never)).toHaveProperty("error");
    expect(state.inserted).toHaveLength(0);
  });

  it("saves a comparison with a title naming the papers", async () => {
    state.docs = [{ id: A, title: "Paper A" }, { id: B, title: "Paper B" }];
    const cells = COMPARE_FIELDS.map((f) => ({ field: f.id, label: f.label, value: NOT_STATED, status: "not_stated" as const, numbersNotInQuote: [] }));
    const papers: VerifiedPaper[] = [{ n: 1, documentId: A, title: "a", cells }, { n: 2, documentId: B, title: "b", cells }];
    expect(await saveAiNote({ kind: "comparison", papers })).toEqual({ id: "note-1", downgraded: 0 });
    expect(state.inserted[0]).toMatchObject({ kind: "comparison", title: "Comparison: Paper A / Paper B", question: null, document_ids: [A, B] });
  });

  it("explains the 1,000-note limit", async () => {
    state.insertError = { message: "pdf_ai_notes_full" };
    expect(await saveAiNote({ kind: "answer", question: "q", result })).toEqual({ error: expect.stringContaining("1,000 saved notes") });
  });
});
