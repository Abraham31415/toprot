import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const STUDY = id(1);
const t: { rows: Record<string, Row[]>; kept: Row[]; otherWrites: string[]; asked: { feature: string; user: string } | null; outcome: Row | null; model: unknown; access: Row } = { rows: {}, kept: [], otherWrites: [], asked: null, outcome: null, model: null, access: {} };

const db = {
  from: (table: string) => {
    let list = t.rows[table] ?? [];
    const q: Record<string, unknown> = {
      select: () => q, order: () => q, limit: () => q,
      eq: (k: string, v: unknown) => { list = list.filter((r) => !(k in r) || r[k] === v); return q; },
      in: (k: string, v: unknown[]) => { list = list.filter((r) => v.includes(r[k])); return q; },
      maybeSingle: async () => ({ data: list[0] ?? null }),
      then: (f: (v: unknown) => unknown) => f({ data: list, error: null }),
      upsert: async (rows: Row[]) => { if (table === "study_evidence_suggestions") t.kept.push(...rows); else t.otherWrites.push(table); return { error: null }; },
      update: () => { t.otherWrites.push(table); return q; }, insert: () => { t.otherWrites.push(table); return q; },
    };
    return q;
  },
};
vi.mock("@anthropic-ai/sdk", () => ({ default: class {} }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/collab/access", () => ({ requireProject: async () => (t.access.ok ? { ok: true, supabase: db, userId: "u1" } : t.access) }));
vi.mock("@/lib/pdf/filing", () => ({ filingsForReference: async () => (t.rows.filings ?? []) }));
vi.mock("@/lib/pdf/retrieve", () => ({ hybridPassages: async () => [] }));
vi.mock("@/lib/ai/structured", () => ({ callStructured: async () => ({ value: t.model, usage: {} }) }));
vi.mock("@/lib/ai", () => ({
  UNTRUSTED_SYSTEM_NOTICE: "",
  runAiOperation: async (o: { feature: string; untrustedText: string; call: (a: Row) => Promise<{ value: unknown }> }) => {
    t.asked = { feature: o.feature, user: o.untrustedText };
    return t.outcome ?? { ok: true, value: (await o.call({ model: "m", maxOutputTokens: 1, signal: null })).value, chargedCredits: 5 };
  },
}));

import { fillRowFromPdf, fillRowsFromAbstracts } from "../ai-actions";

const KEY = "key-12345678";
beforeEach(() => {
  process.env.ANTHROPIC_API_KEY = "test";
  t.kept = []; t.otherWrites = []; t.asked = null; t.outcome = null; t.model = { papers: [] }; t.access = { ok: true };
  t.rows = {
    study_evidence: [{ id: id(10), study_id: STUDY, reference_id: id(20), cells: { design: "My own words" } }, { id: id(11), study_id: STUDY, reference_id: id(21), cells: {} }],
    study_references: [{ id: id(20), study_id: STUDY, title: "Myopia in Gulu", authors: ["Okello J"], year: 2020, abstract: "A survey of 450 adults in Gulu." }, { id: id(21), study_id: STUDY, title: "No abstract", authors: [], abstract: "" }],
    study_evidence_columns: [{ key: "c_abcd1234", study_id: STUDY, label: "Response rate", help: "Overall" }],
    study_evidence_suggestions: [],
  };
});

describe("filling rows from abstracts", () => {
  it("asks only about empty cells, keeps checked suggestions and writes no cell", async () => {
    t.model = { papers: [{ paper: 1, cells: [{ column: "population", value: "450 adults in Gulu", quote: "450 adults in Gulu" }, { column: "design", value: "Survey", quote: "A survey" }, { column: "c_abcd1234", value: "91%", quote: "survey of 450 adults" }] }] };
    const r = await fillRowsFromAbstracts(STUDY, [id(10), id(11)], KEY);
    expect(r).toMatchObject({ ok: true, credits: 5 });
    expect(t.asked!.feature).toBe("evidence_fill_abstracts");
    expect(t.asked!.user).toContain("c_abcd1234: Response rate (Overall)");
    expect(t.asked!.user).not.toContain("design");
    expect(t.asked!.user).not.toContain("[Paper 2]");
    const state = Object.fromEntries(t.kept.map((k) => [k.column_key, k.state]));
    expect(state).toMatchObject({ population: "suggested", c_abcd1234: "unchecked", outcome: "not_stated" });
    expect(state).not.toHaveProperty("design");
    expect(t.otherWrites).toEqual([]);
  });
  it("does not call the model when nothing can be read", async () => {
    expect(await fillRowsFromAbstracts(STUDY, [id(11)], KEY)).toMatchObject({ ok: false, skip: true });
    expect(t.asked).toBeNull();
  });
  it("passes on a plan refusal, and marks only the pace limits as worth trying again", async () => {
    t.outcome = { ok: false, code: "plan_required", message: "Upgrade" };
    expect(await fillRowsFromAbstracts(STUDY, [id(10)], KEY)).toEqual({ ok: false, error: "Upgrade" });
    t.outcome = { ok: false, code: "rate_limited", message: "Wait" };
    expect(await fillRowsFromAbstracts(STUDY, [id(10)], KEY)).toEqual({ ok: false, error: "Wait", busy: true });
    expect(t.kept).toEqual([]);
  });
  it("refuses too many rows, bad ids and people who cannot edit", async () => {
    expect((await fillRowsFromAbstracts(STUDY, Array.from({ length: 11 }, (_, i) => id(i + 50)), KEY)).ok).toBe(false);
    expect((await fillRowsFromAbstracts("x", [id(10)], KEY)).ok).toBe(false);
    t.access = { ok: false, error: "Read only" };
    expect(await fillRowsFromAbstracts(STUDY, [id(10)], KEY)).toEqual({ ok: false, error: "Read only" });
    expect(t.asked).toBeNull();
  });
});

describe("filling a row from its PDF", () => {
  it("says when there is no PDF, without spending anything", async () => {
    expect(await fillRowFromPdf(STUDY, id(10), KEY)).toMatchObject({ ok: false, skip: true });
    expect(t.asked).toBeNull();
  });
  it("reads the PDF for the project's own columns too, with the page", async () => {
    t.rows.filings = [{ documentId: "d1" }];
    t.rows.pdf_documents = [{ id: "d1", title: "P", text_source: "pdf", status: "ready" }];
    t.rows.pdf_chunks = [{ id: 1, document_id: "d1", page: 4, idx: 0, text: "The response rate was 91% overall." }];
    t.model = { cells: [{ column: "c_abcd1234", value: "91%", excerpt: 1, quote: "response rate was 91% overall" }] };
    const r = await fillRowFromPdf(STUDY, id(10), KEY);
    expect(r.ok && r.suggestions.find((s) => s.column === "c_abcd1234")).toMatchObject({ state: "suggested", source: "pdf", value: "91%", page: 4 });
    expect(t.asked!.feature).toBe("evidence_fill");
  });
});
