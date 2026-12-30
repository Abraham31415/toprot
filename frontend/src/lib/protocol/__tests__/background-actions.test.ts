import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Work } from "@/lib/literature/types";

// The protocol's Background AI actions (PR 11), with Supabase, the databases and the AI call replaced by fakes. The real checks run.

type Row = Record<string, unknown>;
const STUDY = "22222222-2222-4222-8222-222222222222";
const REF = "11111111-1111-4111-8111-111111111111";
const state: { refs: Row[]; works: Work[]; drafting: boolean; aiOut: unknown; aiUser: string[]; filed: { documentId: string; referenceId: string | null }[] } =
  { refs: [], works: [], drafting: true, aiOut: null, aiUser: [], filed: [] };

const supabase = {
  rpc: async () => ({ data: [], error: null }),
  from: (table: string) => ({
    select: () => {
      const chain: Record<string, unknown> = {};
      for (const m of ["eq", "order", "limit", "in"]) chain[m] = () => chain;
      chain.maybeSingle = async () => (table === "protocol_versions" ? { data: { id: "v1", study_title: "Glaucoma in Kampala", study_design: "Cross-sectional" } } : { data: null });
      chain.then = (res: (v: unknown) => unknown) => res({
        data: table === "study_references" ? state.refs
          : table === "protocol_objectives" ? [{ ref: REF, objective_type: "secondary", description: "To determine the prevalence of glaucoma" }]
            : [],
        error: null,
      });
      return chain;
    },
  }),
};

vi.mock("@/lib/collab/access", () => ({ requireProject: async () => ({ ok: true, supabase, userId: "u1", role: "owner", canWrite: true }) }));
vi.mock("@/lib/assistant/data", () => ({ knownRefsFor: async () => state.refs.map((r) => ({ id: r.id, families: [] })) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@anthropic-ai/sdk", () => ({ default: class {} }));
vi.mock("@/lib/pdf/retrieve", () => ({ hybridPassages: async () => [] }));
vi.mock("@/lib/pdf/embed", () => ({ embeddingsEnabled: () => false, embedTexts: async () => [] }));
vi.mock("@/lib/pdf/filing", () => ({ filingsForStudy: async () => state.filed }));
vi.mock("@/app/studies/[id]/writing/ai-actions", () => ({ getDraftingSetting: async () => ({ allowed: state.drafting, canChange: true, available: true }) }));
vi.mock("@/lib/ai", () => ({
  UNTRUSTED_SYSTEM_NOTICE: "", wrapUntrusted: (s: string) => s,
  runAiOperation: async (o: { call: (c: unknown) => Promise<{ value: unknown }> }) => ({ ok: true, value: (await o.call({ model: "m", maxOutputTokens: 100, signal: undefined })).value, chargedCredits: 3 }),
}));
vi.mock("@/lib/ai/structured", () => ({ callStructured: async (_c: unknown, o: { user: string }) => { state.aiUser.push(o.user); return { value: state.aiOut, usage: {} }; } }));
vi.mock("@/lib/literature/search", () => ({
  envFromProcess: () => ({}),
  searchAll: async () => ({ works: state.works, perSource: [{ source: "semanticscholar", total: 0, notes: [], error: "busy" }] }),
}));

const { draftBackgroundField, findBackgroundPapers } = await import("@/app/studies/[id]/protocol/background-actions");

const work = (p: Partial<Work>): Work => ({ id: `openalex:${p.title}`, source: "openalex", type: "article", title: "A paper", authors: [{ family: "Tham", given: "Y" }], year: 2014, ...p } as Work);
const ref = (id: string, title: string, abstract: string, doi?: string): Row => ({ id, study_id: STUDY, title, abstract, doi: doi ?? null, authors: ["Tham Y"], year: 2014, type: "article" });

beforeEach(() => {
  process.env.ANTHROPIC_API_KEY = "test";
  Object.assign(state, { refs: [], works: [], drafting: true, aiOut: null, aiUser: [], filed: [] });
});

describe("findBackgroundPapers", () => {
  it("leaves out papers already in the project and retracted papers, and names databases that failed", async () => {
    state.refs = [ref("r1", "Saved paper", "", "10.1/saved")];
    state.works = [
      work({ title: "Saved paper", doi: "10.1/SAVED" }),
      work({ title: "Retracted paper", isRetracted: true }),
      work({ title: "New paper", doi: "10.1/new", abstract: "x".repeat(200) }),
    ];
    const r = await findBackgroundPapers(STUDY, "glaucoma prevalence");
    expect(r.value?.papers.map((p) => p.title)).toEqual(["New paper"]);
    expect(r.value).toMatchObject({ alreadySaved: 1, retracted: 1, unavailable: ["Semantic Scholar"] });
    expect(r.value?.papers[0]).toMatchObject({ hasAbstract: true, work: { doi: "10.1/new" } });
  });
  it("needs a few words", async () => {
    expect((await findBackgroundPapers(STUDY, " a ")).error).toMatch(/few words/);
  });
});

describe("draftBackgroundField", () => {
  it("stays off until a paper is filed, and when drafting is switched off", async () => {
    expect(await draftBackgroundField(STUDY, "burden", {}, "key-12345")).toEqual({ error: expect.stringMatching(/File at least one paper/) });
    state.refs = [ref(REF, "Global glaucoma", "Global prevalence of glaucoma was 3.54% in people aged 40-80 years.")];
    state.drafting = false;
    expect(await draftBackgroundField(STUDY, "burden", {}, "key-12345")).toEqual({ error: expect.stringMatching(/switched off/) });
  });

  it("drafts only from filed papers and keeps only figures found in the paper cited", async () => {
    state.refs = [ref(REF, "Global glaucoma", "Global prevalence of glaucoma was 3.54% in people aged 40-80 years.")];
    // Source 1 is the study's own details; source 2 is the saved paper.
    state.aiOut = {
      paragraphs: [{ sentences: [
        { text: "Worldwide, 3.54% of people aged 40-80 years have glaucoma.", sources: [2], quotes: [{ source: 2, quote: "Global prevalence of glaucoma was 3.54%" }] },
        { text: "About 64.3 million people have glaucoma.", sources: [2] },
      ] }],
      gaps: ["Figures for East Africa"],
    };
    const r = await draftBackgroundField(STUDY, "burden", { country: "Uganda", region: "Eastern Africa" }, "key-12345");
    expect("value" in r && r.value).toEqual({ text: "Worldwide, 3.54% of people aged 40-80 years have glaucoma.", refIds: [REF], cites: [{ s: "Worldwide, 3.54% of people aged 40-80 years have glaucoma.", ids: [REF] }], leftOut: 1, gaps: ["Figures for East Africa"], papers: 1 });
    expect("credits" in r && r.credits).toBe(3);
    expect(state.aiUser[0]).toContain("Country: Uganda");
    expect(state.aiUser[0]).toContain("Global prevalence of glaucoma was 3.54%");
  });

  it("refuses an unknown field", async () => {
    expect(await draftBackgroundField(STUDY, "nonsense", {}, "key-12345")).toEqual({ error: "Invalid request." });
  });
});
