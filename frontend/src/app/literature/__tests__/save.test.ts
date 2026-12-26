import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Work } from "@/lib/literature/types";

type Row = Record<string, unknown>;
const state: { profile: { id: string; role: string | null } | null; existing: Row[]; inserted: Row[]; insertError: string | null; rejectSources: string[]; readError: string | null; verified: Record<string, Work | null | Error>; evidence: Row[]; evidenceInserted: Row[]; collections: Row[]; refsAsked: Row[] } = {
  profile: null, existing: [], inserted: [], insertError: null, rejectSources: [], readError: null, verified: {}, evidence: [], evidenceInserted: [], collections: [], refsAsked: [],
};

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/profile", () => ({ getCurrentProfile: async () => state.profile }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => ({
      select: () => {
        const c: Record<string, unknown> = {};
        const where: Row = {};
        c.eq = (k: string, v: unknown) => { where[k] = v; return c; };
        c.order = () => c;
        c.range = () => c;
        c.maybeSingle = async () => ({ data: table === "reference_collections" ? state.collections.find((x) => x.id === where.id && x.study_id === where.study_id) ?? null : null, error: null });
        c.then = (r: (v: unknown) => unknown) => r({ data: table === "study_evidence" ? state.evidence : state.existing, error: state.readError ? { message: state.readError } : null }); return c; },
      insert: async (row: Row | Row[]) => {
        if (table === "study_evidence") { state.evidenceInserted.push(...(Array.isArray(row) ? row : [row])); return { error: null }; }
        if (state.insertError) return { error: { message: state.insertError } };
        // Mirrors study_references_source_check on a database where the source list SQL has not been run yet.
        if (state.rejectSources.includes(String((row as Row).source))) return { error: { code: "23514", message: 'new row for relation "study_references" violates check constraint "study_references_source_check"' } };
        state.inserted.push(row as Row); return { error: null };
      },
    }),
  }),
}));
vi.mock("@/lib/literature/search", async () => {
  const { LiteratureError } = await import("@/lib/literature/types");
  return {
    // Mirrors the real batch: one outcome per record, in order, with errors as values.
    fetchVerifiedWorks: async (refs: { doi?: string; pmid?: string; openalexId?: string; source?: string }[]) => refs.map((ref) => {
      state.refsAsked.push(ref);
      const v = state.verified[ref.doi ?? ref.pmid ?? ref.openalexId ?? ""];
      if (v instanceof Error) return { work: null, error: v instanceof LiteratureError ? v : new LiteratureError(v.message) };
      return { work: v ?? null };
    }),
  };
});

// Permission is the project role, not the profile label. In these tests the fake "student" is the project owner and the
// fake "supervisor" is a read-only member, so the same cases still prove that a user without write access is refused.
vi.mock("@/lib/collab/access", async () => {
  const { createClient } = await import("@/lib/supabase/server");
  const { getCurrentProfile } = await import("@/lib/supabase/profile");
  return {
    requireProject: async () => {
      const p = await getCurrentProfile();
      if (!p) return { ok: false, error: "Sign in to continue.", status: 401 };
      if (p.role !== "student") return { ok: false, error: "You have read-only access to this project.", status: 403 };
      return { ok: true, supabase: await createClient(), userId: p.id, role: "owner", canWrite: true, isOwner: true };
    },
    listWritableStudies: async () => [],
  };
});

import { saveWorksToStudy } from "../actions";
import { LiteratureError } from "@/lib/literature/types";

const W = (over: Partial<Work> = {}): Work => ({ id: "crossref:10.1000/a", source: "crossref", type: "article-journal", title: "Vitamin A supplementation and child mortality", authors: [{ family: "Smith", given: "John A." }], journal: "The Lancet", year: 2020, doi: "10.1000/a", ...over });

beforeEach(() => {
  state.profile = { id: "u1", role: "student" };
  state.collections = []; state.refsAsked = [];
  state.existing = []; state.inserted = []; state.insertError = null; state.rejectSources = []; state.readError = null; state.evidence = []; state.evidenceInserted = [];
  state.verified = { "10.1000/a": W(), "10.1000/b": W({ id: "crossref:10.1000/b", doi: "10.1000/b", title: "Malaria in pregnancy", year: 2018, authors: [{ family: "Jones", given: "B." }] }) };
});

describe("saveWorksToStudy", () => {
  it("saves records fetched from the source, not whatever the browser sent", async () => {
    const r = await saveWorksToStudy("s1", [{ doi: "10.1000/a", title: "A FAKE TITLE FROM THE BROWSER" }]);
    expect(r).toMatchObject({ saved: 1, skipped: [], failed: [] });
    const row = state.inserted[0];
    expect(row.title).toBe("Vitamin A supplementation and child mortality");
    expect(row).toMatchObject({ study_id: "s1", source: "crossref", doi: "10.1000/a", identifier_type: "doi", display_order: 0, work_type: "article-journal" });
    expect(row.authors).toEqual(["Smith JA"]);
    expect(row.author_details).toEqual([{ family: "Smith", given: "John A." }]);
  });
  it("stores open-access information only when the source reported it", async () => {
    state.verified["10.1000/a"] = W({ source: "openalex", id: "openalex:W1", openalexId: "W1", openAccess: { isOa: true, url: "https://example.org/free" } });
    await saveWorksToStudy("s1", [{ doi: "10.1000/a" }]);
    expect(state.inserted[0]).toMatchObject({ is_open_access: true, open_access_url: "https://example.org/free", openalex_id: "W1" });
    state.inserted = [];
    state.verified["10.1000/b"] = W({ doi: "10.1000/b", title: "Other work entirely", openAccess: { isOa: false } });
    await saveWorksToStudy("s1", [{ doi: "10.1000/b" }]);
    expect(state.inserted[0]).toMatchObject({ is_open_access: false, open_access_url: null });
    state.inserted = [];
    state.verified["10.1000/a"] = W({ openAccess: undefined });
    await saveWorksToStudy("s1", [{ doi: "10.1000/a" }]);
    expect(state.inserted[0].is_open_access).toBeNull();
  });
  it("skips records already in the study, matching by DOI or by title, and appends after existing order", async () => {
    state.existing = [{ title: "Already here", authors: ["Smith JA"], doi: "10.1000/A", pmid: null, journal: null, year: 2020, volume: null, issue: null, pages: null, display_order: 4 }];
    const r = await saveWorksToStudy("s1", [{ doi: "10.1000/a" }, { doi: "10.1000/b" }]);
    expect(r.saved).toBe(1);
    expect(r.skipped).toHaveLength(1);
    expect(state.inserted[0]).toMatchObject({ doi: "10.1000/b", display_order: 5 });
  });
  it("does not save the same record twice in one batch", async () => {
    const r = await saveWorksToStudy("s1", [{ doi: "10.1000/a" }, { doi: "10.1000/a" }]);
    expect(r.saved).toBe(1);
    expect(r.skipped).toHaveLength(1);
  });
  it("reports records no source can verify instead of saving a guess", async () => {
    const r = await saveWorksToStudy("s1", [{ doi: "10.1000/unknown", title: "Mystery paper" }]);
    expect(r.saved).toBe(0);
    expect(r.failed[0]).toMatchObject({ title: "Mystery paper", reason: expect.stringMatching(/No source returned this record/) });
    expect(state.inserted).toHaveLength(0);
  });
  it("stops the batch on a rate limit and reports what happened", async () => {
    state.verified["10.1000/b"] = new LiteratureError("Crossref is limiting requests right now.", 429, 60);
    const r = await saveWorksToStudy("s1", [{ doi: "10.1000/a" }, { doi: "10.1000/b" }, { doi: "10.1000/a2" }]);
    expect(r.saved).toBe(1);
    expect(r.failed).toHaveLength(1);
    expect(r.failed[0].reason).toMatch(/limiting requests/);
  });
  it("keeps going after a non-rate-limit failure", async () => {
    state.verified["10.1000/a"] = new LiteratureError("Crossref returned an error (500).", 502);
    const r = await saveWorksToStudy("s1", [{ doi: "10.1000/a" }, { doi: "10.1000/b" }]);
    expect(r.saved).toBe(1);
    expect(r.failed).toHaveLength(1);
  });
  it("requires a signed-in student, a non-empty selection and a sensible batch size", async () => {
    state.profile = null;
    expect((await saveWorksToStudy("s1", [{ doi: "10.1000/a" }])).error).toMatch(/Sign in/);
    state.profile = { id: "u2", role: "supervisor" };
    expect((await saveWorksToStudy("s1", [{ doi: "10.1000/a" }])).error).toMatch(/read-only access/);
    state.profile = { id: "u1", role: "student" };
    expect((await saveWorksToStudy("s1", [])).error).toMatch(/at least one/);
    expect((await saveWorksToStudy("s1", Array.from({ length: 26 }, () => ({ doi: "10.1000/a" })))).error).toMatch(/at most 25/);
    expect(state.inserted).toHaveLength(0);
  });
  it("saves Europe PMC and Semantic Scholar records with their own source", async () => {
    state.verified["10.1000/e"] = W({ id: "europepmc:MED:1", source: "europepmc", doi: "10.1000/e", title: "ROP in Kampala", authors: [{ family: "Okello", given: "P." }] });
    state.verified["10.1000/s"] = W({ id: "semanticscholar:abc", source: "semanticscholar", doi: "10.1000/s", title: "ROP screening in Africa", authors: [{ family: "Nabirye", given: "R." }] });
    const r = await saveWorksToStudy("s1", [{ doi: "10.1000/e", source: "europepmc" }, { doi: "10.1000/s", source: "semanticscholar" }]);
    expect(r).toMatchObject({ saved: 2, failed: [] });
    expect(state.inserted.map((x) => x.source)).toEqual(["europepmc", "semanticscholar"]);
  });
  it("still saves every record when the database does not yet accept a source, as an imported reference", async () => {
    state.rejectSources = ["europepmc", "semanticscholar"];
    state.verified["10.1000/e"] = W({ id: "europepmc:MED:1", source: "europepmc", doi: "10.1000/e", title: "ROP in Kampala", authors: [{ family: "Okello", given: "P." }] });
    const r = await saveWorksToStudy("s1", [{ doi: "10.1000/a" }, { doi: "10.1000/e", source: "europepmc" }], { evidence: true });
    expect(r).toMatchObject({ saved: 2, failed: [], addedToEvidence: 2 });
    expect(state.inserted.map((x) => x.source)).toEqual(["crossref", "import"]);
  });
  it("never shows the database's own wording when a record is refused", async () => {
    state.insertError = 'new row for relation "study_references" violates check constraint "study_references_title_check"';
    const r = await saveWorksToStudy("s1", [{ doi: "10.1000/a" }]);
    expect(r.failed[0].reason).not.toMatch(/relation|constraint|study_references/);
    expect(r.failed[0].reason).toMatch(/References accept/);
  });
  it("surfaces database errors per record", async () => {
    state.insertError = "row-level security";
    const r = await saveWorksToStudy("s1", [{ doi: "10.1000/a" }]);
    expect(r.saved).toBe(0);
    expect(r.failed[0].reason).toBe("You can no longer edit this project's references.");
    state.readError = "boom";
    expect((await saveWorksToStudy("s1", [{ doi: "10.1000/a" }])).error).toBe("boom");
  });

  it("adds saved records, and records already in the study, to the evidence table when asked, once each", async () => {
    state.verified["123"] = W({ id: "pubmed:123", source: "pubmed", doi: undefined, pmid: "123", title: "Trachoma in Karamoja", year: 2019, publicationTypes: ["Journal Article", "Observational Study"] });
    state.existing = [{ id: "r-old", doi: "10.1000/b", pmid: null, authors: ["Jones B"], title: "Malaria in pregnancy", journal: null, year: 2018, volume: null, issue: null, pages: null, display_order: 4 }];
    state.evidence = [{ reference_id: "r-other", display_order: 7 }];
    const r = await saveWorksToStudy("s1", [{ pmid: "123" }, { doi: "10.1000/b" }], { evidence: true });
    expect(r).toMatchObject({ saved: 1, addedToEvidence: 2 });
    expect(state.evidenceInserted).toHaveLength(2);
    const newId = state.inserted[0].id;
    expect(state.evidenceInserted[0]).toMatchObject({ study_id: "s1", reference_id: newId, cells: { design: "Observational Study" }, display_order: 8, updated_by: "u1" });
    expect(state.evidenceInserted[1]).toMatchObject({ reference_id: "r-old", display_order: 9 });
    state.evidence = [{ reference_id: "r-old", display_order: 0 }];
    state.evidenceInserted = [];
    const again = await saveWorksToStudy("s1", [{ doi: "10.1000/b" }], { evidence: true });
    expect(again.addedToEvidence).toBe(0);
    expect(state.evidenceInserted).toHaveLength(0);
  });
  it("reports, for each item in order, the reference it was saved as or already had", async () => {
    state.existing = [{ id: "r-old", doi: "10.1000/b", pmid: null, authors: ["Jones B"], title: "Malaria in pregnancy", journal: null, year: 2018, volume: null, issue: null, pages: null, display_order: 0 }];
    const r = await saveWorksToStudy("s1", [{ doi: "10.1000/a" }, { doi: "10.1000/b" }, { doi: "10.1000/none" }]);
    expect(r.referenceIds).toEqual([state.inserted[0].id, "r-old", null]);
  });
  it("does not touch the evidence table unless asked", async () => {
    await saveWorksToStudy("s1", [{ doi: "10.1000/a" }]);
    expect(state.evidenceInserted).toHaveLength(0);
  });
  it("fetches each record from the source it was found in, and ignores an unknown source", async () => {
    await saveWorksToStudy("s1", [{ doi: "10.1000/a", source: "pubmed" }, { doi: "10.1000/b", source: "elsewhere" as never }]);
    expect(state.refsAsked[0]).toMatchObject({ doi: "10.1000/a", source: "pubmed" });
    expect(state.refsAsked[1].source).toBeUndefined();
  });
  it("files saved records in a collection of the same project, and refuses one from elsewhere", async () => {
    const C = "11111111-1111-4111-8111-111111111111";
    state.collections = [{ id: C, study_id: "s1" }];
    expect((await saveWorksToStudy("s1", [{ doi: "10.1000/a" }], { collectionId: C })).saved).toBe(1);
    expect(state.inserted[0].collection_id).toBe(C);
    state.inserted = [];
    expect((await saveWorksToStudy("s2", [{ doi: "10.1000/a" }], { collectionId: C })).error).toMatch(/not in this project/);
    expect((await saveWorksToStudy("s1", [{ doi: "10.1000/a" }], { collectionId: "junk" })).error).toMatch(/Unknown collection/);
    expect(state.inserted).toEqual([]);
    await saveWorksToStudy("s1", [{ doi: "10.1000/b" }]);
    expect(state.inserted[0].collection_id).toBeNull();
  });
});
