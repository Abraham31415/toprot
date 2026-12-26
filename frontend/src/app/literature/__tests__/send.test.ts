import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
const state: { canWrite: boolean; collections: Row[]; settings: Row | null; logged: Row[]; deletedSearches: string[]; logFailAt: number; upserts: Row[] } = {
  canWrite: true, collections: [], settings: null, logged: [], deletedSearches: [], logFailAt: -1, upserts: [],
};

const fakeDb = {
  from: (table: string) => {
    const where: Row = {};
    const q: Record<string, unknown> = {};
    q.eq = (k: string, v: unknown) => { where[k] = v; return q; };
    // Rows of a table that match every .eq() so far.
    q.limit = async (n: number) => ({ data: state.collections.filter((c) => Object.entries(where).every(([k, v]) => (c[k] ?? false) === v)).slice(0, n), error: null });
    q.maybeSingle = async () => {
      if (table === "reference_collections") return { data: state.collections.find((c) => c.id === where.id && c.study_id === where.study_id) ?? null, error: null };
      return { data: state.settings, error: null };
    };
    return {
      select: () => q,
      insert: (row: Row) => ({ select: () => ({ single: async () => {
        if (state.collections.some((c) => c.study_id === row.study_id && c.name === row.name)) return { data: null, error: { message: "duplicate key value violates unique constraint" } };
        const id = `00000000-0000-4000-8000-00000000000${state.collections.length + 1}`;
        state.collections.push({ ...row, id });
        return { data: { id }, error: null };
      } }) }),
      delete: () => { const d: Record<string, unknown> = {}; const w: Row = {}; d.eq = (k: string, v: unknown) => { w[k] = v; if (k === "study_id") state.collections = state.collections.filter((c) => c.id !== w.id); return d; }; return d; },
      upsert: async (row: Row) => { state.upserts.push(row); return { error: null }; },
    };
  },
};

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/profile", () => ({ getCurrentProfile: async () => ({ id: "u1", role: "student" }) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => fakeDb }));
vi.mock("@/lib/literature/search", () => ({ fetchVerifiedWorks: async () => [] }));
vi.mock("@/lib/collab/access", () => ({
  requireProject: async () => (state.canWrite ? { ok: true, supabase: fakeDb, userId: "u1", role: "owner", canWrite: true, isOwner: true } : { ok: false, error: "You have read-only access to this project.", status: 403 }),
}));
vi.mock("@/app/studies/[id]/screening/actions", () => ({
  logSearch: async (studyId: string, input: Row) => {
    if (state.logged.length === state.logFailAt) return { ok: false, error: "Could not log the search. Try again." };
    const id = `s${state.logged.length + 1}`;
    state.logged.push({ id, ...input });
    return { ok: true, id };
  },
  deleteSearch: async (studyId: string, id: string) => { state.deletedSearches.push(id); return { ok: true }; },
}));

import { countSendDuplicates, startSearchSend } from "../actions";

const STUDY = "11111111-1111-4111-8111-111111111111";
const entry = (source: string, n: number | null) => ({ source, query: "q", filters: "", resultsCount: n, recordsIdentified: n ?? 100, note: 'Sent to Screening as the collection "PubMed: q (2026-12-15)".' });

beforeEach(() => {
  state.canWrite = true; state.collections = []; state.settings = null; state.logged = []; state.deletedSearches = []; state.logFailAt = -1; state.upserts = [];
});

describe("startSearchSend", () => {
  it("creates a collection named after the search and logs each database", async () => {
    const r = await startSearchSend(STUDY, { name: "PubMed: q (2026-12-15)", entries: [entry("PubMed", 40), entry("Semantic Scholar", null)] });
    expect(r).toMatchObject({ collectionName: "PubMed: q (2026-12-15)", reviewSet: "all" });
    expect(state.logged.map((l) => [l.source, l.kind, l.recordsIdentified])).toEqual([["PubMed", "database", 40], ["Semantic Scholar", "database", 100]]);
  });
  it("logs a citation search as another method and marks its collection for PRISMA's second column", async () => {
    await startSearchSend(STUDY, { name: "OpenAlex: references of T (2026-12-26)", otherMethods: true, entries: [{ ...entry("OpenAlex", 31), kind: "other" as const }] });
    expect(state.logged.map((l) => l.kind)).toEqual(["other"]);
    expect(state.collections[0]).toMatchObject({ other_methods: true });
    await startSearchSend(STUDY, { name: "PubMed: q (2026-12-26)", entries: [entry("PubMed", 4)] });
    expect(state.logged[1].kind).toBe("database");
    expect(state.collections[1].other_methods).toBeUndefined();
  });
  it("numbers the collection when the name is taken, and says so in the log notes", async () => {
    state.collections.push({ id: "x", study_id: STUDY, name: "PubMed: q (2026-12-15)" });
    const r = await startSearchSend(STUDY, { name: "PubMed: q (2026-12-15)", entries: [entry("PubMed", 40)] });
    expect(r.collectionName).toBe("PubMed: q (2026-12-15) (2)");
    expect(state.logged[0].note).toBe('Sent to Screening as the collection "PubMed: q (2026-12-15) (2)".');
  });
  it("removes what it made when a database cannot be logged", async () => {
    state.logFailAt = 1;
    const r = await startSearchSend(STUDY, { name: "C", entries: [entry("PubMed", 40), entry("OpenAlex", 9)] });
    expect(r.error).toBe("Could not log the search. Try again.");
    expect(state.deletedSearches).toEqual(["s1"]);
    expect(state.collections).toEqual([]);
  });
  it("adds the new collection to the review set when Screening screens chosen collections", async () => {
    state.collections.push({ id: "22222222-2222-4222-8222-222222222222", study_id: STUDY, name: "First search", in_review: true });
    const r = await startSearchSend(STUDY, { name: "C", entries: [entry("PubMed", 1)] });
    expect(r).toMatchObject({ reviewSet: "collections", collectionName: "C" });
    expect(state.collections.find((c) => c.id === r.collectionId)).toMatchObject({ in_review: true });
  });
  it("leaves the new collection out of the flag when Screening screens all references", async () => {
    state.collections.push({ id: "22222222-2222-4222-8222-222222222222", study_id: STUDY, name: "Background", in_review: false });
    const r = await startSearchSend(STUDY, { name: "C", entries: [entry("PubMed", 1)] });
    expect(r.reviewSet).toBe("all");
    expect(state.collections.find((c) => c.id === r.collectionId)).toMatchObject({ in_review: false });
  });
  it("refuses without write access, without entries, or with a bad name", async () => {
    expect((await startSearchSend(STUDY, { name: "C", entries: [] })).error).toMatch(/between 1 and 5/);
    expect((await startSearchSend(STUDY, { name: " ", entries: [entry("PubMed", 1)] })).error).toMatch(/1 to 80/);
    state.canWrite = false;
    expect((await startSearchSend(STUDY, { name: "C", entries: [entry("PubMed", 1)] })).error).toMatch(/read-only/);
    expect(state.collections).toEqual([]);
  });
});

describe("countSendDuplicates", () => {
  const COL = "00000000-0000-4000-8000-000000000001";
  beforeEach(() => { state.collections.push({ id: COL, study_id: STUDY, name: "C" }); });
  it("adds the duplicates when Screening screens all references", async () => {
    state.settings = { duplicates_removed: 7 };
    expect(await countSendDuplicates(STUDY, COL, 5)).toEqual({ counted: true });
    expect(state.upserts[0]).toMatchObject({ study_id: STUDY, duplicates_removed: 12 });
    state.settings = null;
    await countSendDuplicates(STUDY, COL, 3);
    expect(state.upserts[1]).toMatchObject({ duplicates_removed: 3 });
  });
  it("adds the duplicates when the send's collection is one of the collections Screening screens", async () => {
    state.collections[0].in_review = true;
    state.collections.push({ id: "22222222-2222-4222-8222-222222222222", study_id: STUDY, name: "First search", in_review: true });
    state.settings = { duplicates_removed: 7 };
    expect(await countSendDuplicates(STUDY, COL, 5)).toEqual({ counted: true });
    expect(state.upserts[0]).toMatchObject({ study_id: STUDY, duplicates_removed: 12 });
  });
  it("leaves the count alone when Screening screens other collections only", async () => {
    state.collections.push({ id: "22222222-2222-4222-8222-222222222222", study_id: STUDY, name: "First search", in_review: true });
    state.settings = { duplicates_removed: 7 };
    expect(await countSendDuplicates(STUDY, COL, 5)).toEqual({ counted: false });
    expect(state.upserts).toEqual([]);
  });
  it("refuses a collection from elsewhere or a bad number", async () => {
    expect(await countSendDuplicates(STUDY, "33333333-3333-4333-8333-333333333333", 1)).toMatchObject({ counted: false, error: expect.any(String) });
    expect(await countSendDuplicates(STUDY, COL, -1)).toMatchObject({ counted: false, error: "Invalid request." });
  });
});
