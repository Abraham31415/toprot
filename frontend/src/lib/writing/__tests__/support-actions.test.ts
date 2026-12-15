import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Work } from "@/lib/literature/types";

// The writing actions for support outside the library, saving a found paper, and filling in abstracts, with Supabase, the
// literature databases and the AI call replaced by fakes. The real checks (quotes found word for word) run unchanged.

type Row = Record<string, unknown>;
const STUDY = "22222222-2222-4222-8222-222222222222";
const MS = "33333333-3333-4333-8333-333333333333";
const state: {
  write: boolean; refs: Row[]; works: Work[][]; searches: string[]; aiOut: unknown; aiUser: string[]; aiCalls: number;
  saveResult: Row; savedRow: Row | null; verified: { work: Partial<Work> | null }[]; updates: { id: unknown; patch: Row }[]; searchError: Error | null;
} = { write: true, refs: [], works: [], searches: [], aiOut: { matches: [] }, aiUser: [], aiCalls: 0, saveResult: {}, savedRow: null, verified: [], updates: [], searchError: null };

const supabase = {
  rpc: async () => ({ data: [], error: null }),
  from: (table: string) => ({
    select: () => {
      const filters: Row = {};
      const chain: Record<string, unknown> = {};
      chain.eq = (c: string, v: unknown) => { filters[c] = v; return chain; };
      for (const m of ["order", "limit", "in"]) chain[m] = () => chain;
      chain.maybeSingle = async () => {
        if (table === "manuscripts") return { data: { id: MS, title: "My paper", content: { type: "doc", content: [] } } };
        if (table === "study_references") return { data: state.savedRow };
        return { data: null };
      };
      chain.then = (res: (v: unknown) => unknown) => res({ data: table === "study_references" ? state.refs : [], error: null });
      return chain;
    },
    update: (patch: Row) => {
      const chain: Record<string, unknown> = {};
      let id: unknown;
      chain.eq = (c: string, v: unknown) => { if (c === "id") id = v; return chain; };
      chain.then = (res: (v: unknown) => unknown) => { state.updates.push({ id, patch }); return res({ error: null }); };
      return chain;
    },
  }),
};

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/collab/access", () => ({
  requireProject: async (_s: string, cap: string) => (cap === "write" && !state.write ? { ok: false, error: "You have read-only access to this project." } : { ok: true, supabase, userId: "u1", role: "owner", canWrite: true }),
}));
vi.mock("@/lib/assistant/data", () => ({ knownRefsFor: async () => [], supabaseProjectData: () => ({ protocolText: async () => "" }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@anthropic-ai/sdk", () => ({ default: class {} }));
vi.mock("@/lib/pdf/retrieve", () => ({ hybridPassages: async () => [] }));
vi.mock("@/lib/pdf/embed", () => ({ embeddingsEnabled: () => false, embedTexts: async () => [] }));
vi.mock("@/lib/ai", () => ({
  UNTRUSTED_SYSTEM_NOTICE: "", wrapUntrusted: (s: string) => s,
  runAiOperation: async (o: { call: (c: unknown) => Promise<{ value: unknown }> }) => ({ ok: true, value: (await o.call({ model: "m", maxOutputTokens: 100, signal: undefined })).value, chargedCredits: 2 }),
}));
vi.mock("@/lib/ai/structured", () => ({ callStructured: async (_c: unknown, o: { user: string }) => { state.aiCalls++; state.aiUser.push(o.user); return { value: state.aiOut, usage: {} }; } }));
vi.mock("@/lib/literature/search", () => ({
  searchAll: async (p: { keywords: string }) => {
    if (state.searchError) throw state.searchError;
    state.searches.push(p.keywords);
    return { works: state.works.shift() ?? [], perSource: [{ source: "semanticscholar", total: 0, notes: [], error: "busy" }] };
  },
  fetchVerifiedWorks: async (refs: unknown[]) => refs.map((_, i) => state.verified[i] ?? { work: null }),
}));
vi.mock("@/app/literature/actions", () => ({ saveWorksToStudy: async () => state.saveResult }));

import { findSupportOutside } from "@/app/studies/[id]/writing/ai-actions";
import { fillMissingAbstracts, saveFoundWork } from "@/app/studies/[id]/writing/actions";
import { LiteratureError } from "@/lib/literature/types";

const ABSTRACT = "We surveyed 2,000 schoolchildren in Kampala. Myopia affected 12% of children aged 10 to 15 years. Prevalence rose with age and with time spent reading.";
const W = (o: Partial<Work>): Work => ({ id: "x", source: "europepmc", type: "article-journal", title: "Myopia in Kampala schools", authors: [{ family: "Okello" }], year: 2021, journal: "BMC Ophthalmology", abstract: ABSTRACT, ...o });
const CLAIM = "Myopia is common among schoolchildren in Kampala.";

beforeEach(() => {
  process.env.ANTHROPIC_API_KEY = "test";
  Object.assign(state, { write: true, refs: [], works: [], searches: [], aiOut: { matches: [] }, aiUser: [], aiCalls: 0, saveResult: {}, savedRow: null, verified: [], updates: [], searchError: null });
});

describe("findSupportOutside", () => {
  it("searches the databases, skips papers already saved, and returns matches with a verified quote and the paper to save", async () => {
    state.refs = [{ id: "r1", title: "Already saved", doi: "10.1000/saved", authors: [], abstract: "" }];
    state.works = [[W({ id: "1", doi: "10.1000/new" }), W({ id: "2", doi: "10.1000/saved" }), W({ id: "3", doi: "10.1000/x", abstract: "short" })]];
    state.aiOut = { matches: [{ source: 1, relation: "supports", quote: "Myopia affected 12% of children aged 10 to 15 years.", note: "Same city." }, { source: 1, relation: "supports", quote: "invented words", note: "" }] };
    const r = await findSupportOutside(STUDY, MS, CLAIM, "key-12345678");
    if ("error" in r) throw new Error(r.error);
    expect(state.searches[0]).toBe("myopia common schoolchildren kampala");
    // Few results with abstracts: a broader search follows.
    expect(state.searches[1]).toBe("myopia OR common OR schoolchildren OR kampala");
    expect(r.credits).toBe(2);
    expect(r.value).toMatchObject({ checked: 1, alreadySaved: 1, noAbstract: 1, unavailable: ["Semantic Scholar"] });
    expect(r.value.matches).toHaveLength(1);
    expect(r.value.matches[0]).toMatchObject({ refId: null, relation: "supports", label: "Okello 2021, BMC Ophthalmology: Myopia in Kampala schools", work: { doi: "10.1000/new", url: "https://doi.org/10.1000/new" } });
    expect(state.aiUser[0]).toContain("Paper found online (abstract)");
  });
  it("charges nothing when no usable paper is found", async () => {
    state.works = [[], []];
    const r = await findSupportOutside(STUDY, MS, CLAIM, "key-12345678");
    expect(r).toMatchObject({ value: { matches: [], checked: 0 }, credits: 0 });
    expect(state.aiCalls).toBe(0);
  });
  it("refuses claims that are too short or vague, and reports database failures", async () => {
    expect(await findSupportOutside(STUDY, MS, "Too short", "key-12345678")).toEqual({ error: "Select the sentence you want to support (at least a few words)." });
    expect(await findSupportOutside(STUDY, MS, "It is what it is, as it was.", "key-12345678")).toMatchObject({ error: expect.stringMatching(/too few searchable words/) });
    state.searchError = new LiteratureError("None of the databases could be searched right now. Try again in a minute.");
    expect(await findSupportOutside(STUDY, MS, CLAIM, "key-12345678")).toEqual({ error: "None of the databases could be searched right now. Try again in a minute." });
  });
});

describe("saveFoundWork", () => {
  it("saves by identifiers only and returns the saved row to cite", async () => {
    state.saveResult = { saved: 1, skipped: [], failed: [], referenceIds: ["r9"] };
    state.savedRow = { id: "r9", title: "Myopia in Kampala schools" };
    expect(await saveFoundWork(STUDY, { title: "Myopia", doi: "10.1000/new" })).toEqual({ row: { id: "r9", title: "Myopia in Kampala schools" }, existed: false });
  });
  it("returns an existing reference instead of adding it twice, and refuses papers without identifiers or read-only members", async () => {
    state.saveResult = { saved: 0, skipped: [{ title: "x", reason: "Already in this study." }], failed: [], referenceIds: ["r1"] };
    state.savedRow = { id: "r1" };
    expect(await saveFoundWork(STUDY, { doi: "10.1000/saved" })).toMatchObject({ existed: true });
    expect((await saveFoundWork(STUDY, { title: "No ids" })).error).toMatch(/no identifier/);
    state.write = false;
    expect(await saveFoundWork(STUDY, { doi: "10.1000/x" })).toEqual({ error: "You have read-only access to this project." });
  });
});

describe("fillMissingAbstracts", () => {
  it("stores only abstracts a source returns, skips papers already tried, and counts those it cannot look up", async () => {
    state.refs = [
      { id: "a", doi: "10.1000/a", pmid: null, abstract: null },
      { id: "b", doi: null, pmid: "123", abstract: "" },
      { id: "c", doi: null, pmid: null, abstract: null },
      { id: "d", doi: "10.1000/d", pmid: null, abstract: "Has one." },
      { id: "e", doi: "10.1000/e", pmid: null, abstract: null },
    ];
    state.verified = [{ work: { abstract: "Found abstract." } }, { work: { abstract: undefined } }];
    const r = await fillMissingAbstracts(STUDY, ["e"]);
    expect(r).toEqual({ filled: 1, checked: 2, remaining: 0, withoutId: 1, notFound: ["b"] });
    expect(state.updates).toEqual([{ id: "a", patch: { abstract: "Found abstract." } }]);
  });
});
