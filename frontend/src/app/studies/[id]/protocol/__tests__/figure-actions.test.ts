import { beforeEach, describe, expect, it, vi } from "vitest";

const t = vi.hoisted(() => ({ refs: [] as unknown[], pdfs: [] as unknown[], passages: [] as unknown[], works: [] as unknown[], searched: "", access: {} as Record<string, unknown>, asked: null as null | { feature: string; text: string }, outcome: null as unknown, model: {} as unknown }));
const db = { from: () => { const q: Record<string, unknown> = {}; for (const k of ["select", "eq", "order", "limit"]) q[k] = () => q; q.maybeSingle = async () => ({ data: { title: "ROP in Kawempe", study_design: "Cross-sectional" } }); return q; } };
vi.mock("@anthropic-ai/sdk", () => ({ default: class {} }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/collab/access", () => ({ requireProject: async () => (t.access.ok ? { ok: true, supabase: db, userId: "u1" } : t.access) }));
vi.mock("@/lib/writing/project-material", () => ({ projectReferences: async () => t.refs, projectPdfs: async () => t.pdfs, rankRefs: async (_q: string, r: { abstract: string }[]) => r.filter((x) => x.abstract) }));
vi.mock("@/lib/pdf/retrieve", () => ({ hybridPassages: async () => t.passages }));
vi.mock("@/lib/literature/rank-results", () => ({ rankWorks: async (_s: string, w: unknown[]) => w }));
vi.mock("@/lib/literature/search", () => ({ envFromProcess: () => ({}), searchAll: async (p: { keywords: string }) => { t.searched = p.keywords; return { works: t.works }; } }));
vi.mock("@/lib/ai/structured", () => ({ callStructured: async () => ({ value: t.model, usage: {} }) }));
vi.mock("@/lib/ai", () => ({
  UNTRUSTED_SYSTEM_NOTICE: "",
  runAiOperation: async (o: { feature: string; untrustedText: string; call: (a: object) => Promise<{ value: unknown }> }) => { t.asked = { feature: o.feature, text: o.untrustedText }; return t.outcome ?? { ok: true, value: (await o.call({ model: "m", maxOutputTokens: 1 })).value, chargedCredits: 41 }; },
}));
import { findFigures } from "../figure-actions";

const STUDY = "11111111-1111-4111-8111-111111111111", KEY = "key-12345678";
const ask = (over: object = {}) => findFigures(STUDY, { method: "single_proportion", objective: "To determine the prevalence of ROP", from: "saved", words: "prevalence retinopathy", ...over }, KEY);
const figure = { paper: 1, input: "p", value: 18.9, unit: "percent", ci_low: null, ci_high: null, participants: null, place: null, population: null, cautions: [], quote: "the prevalence was 18.9%" };
beforeEach(() => {
  process.env.ANTHROPIC_API_KEY = "x";
  Object.assign(t, { access: { ok: true }, asked: null, outcome: null, searched: "", pdfs: [], passages: [], model: { figures: [figure] },
    refs: [{ id: "r1", label: "Kato et al. 2023", title: "A", abstract: "In adults the prevalence was 18.9%.", doi: "10.1/x", pmid: null }, { id: "r2", label: "B", title: "B", abstract: "A discussion with no figures.", doi: null, pmid: null }],
    works: [{ id: "pubmed:5", source: "pubmed", type: "article-journal", title: "Found", authors: [{ family: "Okello" }], year: 2020, pmid: "5", abstract: "Of 300 infants the prevalence was 18.9%." }] });
});

describe("findFigures", () => {
  it("reads saved papers that give numbers, and returns the reference to cite", async () => {
    const r = await ask();
    expect(r).toMatchObject({ ok: true, read: 1, credits: 41, figures: [{ value: 0.189, refId: "r1", record: null, link: "https://doi.org/10.1/x", year: 2023 }] });
    expect(t.asked!.feature).toBe("sample_size_figures");
    expect(t.asked!.text).not.toContain("no figures");
  });
  it("uses only PDF passages it can cite, with the page", async () => {
    t.pdfs = [{ id: "d1", referenceId: "r1" }, { id: "d2", referenceId: null }];
    t.passages = [{ document_id: "d1", page: 4, text: "Overall the prevalence was 18.9% here." }, { document_id: "d2", page: 1, text: "SECRET 55%" }];
    const r = await ask();
    expect(r.ok && r.figures[0].page).toBe(4);
    expect(t.asked!.text).not.toContain("SECRET");
  });
  it("searches with the researcher's words, and returns what saving a paper needs", async () => {
    const r = await ask({ from: "databases" });
    expect(t.searched).toBe("prevalence retinopathy");
    expect(r.ok && r.figures[0]).toMatchObject({ refId: null, record: { source: "pubmed", pmid: "5" } });
  });
  it("spends nothing when there is nothing to read", async () => {
    t.refs = []; expect((await ask()).ok).toBe(false);
    t.works = []; expect((await ask({ from: "databases" })).ok).toBe(false);
    expect((await ask({ from: "databases", words: " " })).ok).toBe(false);
    expect((await ask({ method: "none" })).ok).toBe(false);
    t.access = { ok: false, error: "Read only" }; expect(await ask()).toEqual({ ok: false, error: "Read only" });
    expect(t.asked).toBeNull();
  });
  it("passes on a plan refusal", async () => {
    t.outcome = { ok: false, code: "plan_required", message: "Upgrade" };
    expect(await ask()).toEqual({ ok: false, error: "Upgrade" });
  });
});
