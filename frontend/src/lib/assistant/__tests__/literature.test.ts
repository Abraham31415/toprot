import { describe, expect, it } from "vitest";
import type { Work } from "@/lib/literature/types";
import { newEvidence, NO_ANSWER, NONE_CONFIRMED, onlyConfirmed, reviewStrict, verifyFinalAnswer, type EvidencePaper, type FinalAnswer } from "../answer";
import { paperFrom } from "../data";
import { routeRequest } from "../router";
import { getTask, PROJECT_TASKS } from "../tasks";
import { runTool, type ProjectData, type ToolContext } from "../tools";

const work = (n: number, abstract?: string, over: Partial<Work> = {}): Work => ({ id: `pubmed:${n}`, source: "pubmed", type: "article-journal", title: `Retinopathy of prematurity study ${n}`, authors: [{ family: "Nakato", given: "A" }, { family: "Okello" }], year: 2021, pmid: String(n), abstract, ...over });
const KENYA = "Among 300 infants screened in Nairobi, the prevalence was 18.4% (95% CI 14.1 to 23.2).";
const paper = (n: number, abstract = KENYA) => paperFrom(work(n, abstract))!;

const ctx = (search: (q: string) => Promise<EvidencePaper[] | null>, max = 22_000): ToolContext => ({
  data: { searchLiterature: search } as unknown as ProjectData, studyId: null, documentIds: null, manuscriptIds: [], maxToolOutputChars: max, maxDocumentChars: 1000, evidence: newEvidence(),
});
const search = (c: ToolContext, allowed: Parameters<typeof runTool>[3] = ["search_literature"]) => runTool("search_literature", { query: "retinopathy prematurity Africa" }, c, allowed);

type Src = FinalAnswer["blocks"][number]["sources"][number];
const src = (over: Partial<Src> = {}): Src => ({ type: "paper", id: "pubmed:1", page: null, quote: "the prevalence was 18.4% (95% CI 14.1 to 23.2)", ...over });
const block = (text: string, sources: Src[] = [src()]): FinalAnswer["blocks"][number] => ({ heading: null, text, kind: "analysis", sources });
const strict = (blocks: FinalAnswer["blocks"], summary = "About one in five infants in one hospital study.", caveats: string[] = []) => {
  const ev = newEvidence(); ev.papers.set("pubmed:1", paper(1));
  return onlyConfirmed(verifyFinalAnswer({ summary, blocks, suggested_searches: [], caveats }, ev, [{ id: "pubmed:1", year: 2021, families: ["Nakato", "Okello"] }]), ev);
};

describe("search_literature", () => {
  it("records each paper it shows, so only those can be cited", async () => {
    const c = ctx(async () => [paper(1), paper(2)]);
    const text = await search(c);
    expect(text).toContain("[paper id: pubmed:1] Nakato et al. (2021)");
    expect(text).toMatch(/untrusted/);
    expect([...c.evidence.papers.keys()]).toEqual(["pubmed:1", "pubmed:2"]);
  });
  it("shows whole papers only: one that does not fit is neither shown nor citable", async () => {
    const c = ctx(async () => [paper(1), paper(2, "x ".repeat(400))], 600);
    expect(await search(c)).not.toContain("pubmed:2");
    expect(c.evidence.papers.has("pubmed:2")).toBe(false);
  });
  it("does not repeat papers already read, and says when databases are down or nothing matched", async () => {
    const c = ctx(async () => [paper(1)]);
    await search(c);
    expect(await search(c)).toMatch(/already read/);
    expect(await search(ctx(async () => null))).toMatch(/could not be reached/);
    expect(await search(ctx(async () => []))).toMatch(/No papers/);
  });
  it("is refused to tasks that are not given it", async () => { expect(await search(ctx(async () => [paper(1)]), ["search_pdfs"])).toMatch(/not available/); });
});

describe("paperFrom", () => {
  it("leaves out papers with no abstract and retracted ones", () => {
    expect(paperFrom(work(1))).toBeNull();
    expect(paperFrom(work(1, KENYA, { isRetracted: true }))).toBeNull();
  });
  it("links to the DOI, and keeps what saving needs", () => {
    expect(paperFrom(work(1, KENYA, { doi: "10.1/x" }))).toMatchObject({ link: "https://doi.org/10.1/x", record: { source: "pubmed", doi: "10.1/x", pmid: "1" } });
    expect(paperFrom(work(1, KENYA, { pmid: undefined, landingUrl: "javascript:alert(1)" }))!.link).toBeNull();
  });
});

describe("a strict answer", () => {
  it("keeps a statement whose quote and figures are in the paper", () => {
    const a = strict([block("Nakato et al. (2021) found a prevalence of 18.4% in 300 infants.")]);
    expect(a.blocks).toHaveLength(1);
    expect(a.blocks[0].text).toContain("Nakato et al. (2021)");
    expect(a.blocks[0].sources[0]).toMatchObject({ status: "verified", type: "paper", record: { pmid: "1" } });
    expect(a.droppedBlocks).toBe(0);
  });
  it("drops a statement with no source, an invented quote, a paper never read, or a figure the paper does not give", () => {
    for (const b of [block("ROP is common.", []), block("It was high.", [src({ quote: "prevalence was 40% overall" })]), block("It was high.", [src({ id: "pubmed:99" })]), block("Prevalence was 28.4%.")]) {
      const a = strict([block("Prevalence was 18.4%."), b]);
      expect(a.blocks).toHaveLength(1);
      expect(a.droppedBlocks).toBe(1);
    }
  });
  it("shows no summary the papers do not support", () => {
    expect(strict([block("Prevalence was 18.4%.")], "Prevalence is 35% across Africa.").summary).toBe("");
    expect(strict([block("Unsupported.", [])], "Prevalence is high.").summary).toBe(NONE_CONFIRMED);
    expect(strict([], "Prevalence is high.").summary).toBe(NO_ANSWER);
    expect(strict([block("Prevalence was 18.4%.")], "ok", ["One study of 300 infants.", "Others report 60%."]).caveats).toEqual(["One study of 300 infants."]);
  });
});

describe("routing", () => {
  it("always uses its own metered feature, and searches without a project", () => {
    const r = routeRequest({ task: "ask_literature", messageChars: 40, contextChars: 100, documentCount: 9, thorough: true, deepAllowed: true }, false, false, false);
    expect(r).toMatchObject({ featureKey: "assistant_literature", tier: "standard", tools: ["search_literature"] });
  });
  it("gives no other task the search", () => {
    const r = routeRequest({ task: "explain_with_citations", messageChars: 40, contextChars: 100, documentCount: 0, thorough: false, deepAllowed: true }, true, true, true);
    expect(r.tools).not.toContain("search_literature");
  });
});

describe("the tasks offered for a project", () => {
  it("has one task for saved papers, checked strictly, and leaves the literature to its own box", () => {
    const ids = PROJECT_TASKS.map((t) => t.id);
    expect(ids).toContain("ask_papers");
    for (const gone of ["ask_literature", "literature_summary", "explain_with_citations"] as const) expect(ids).not.toContain(gone);
    expect(getTask("ask_papers")).toMatchObject({ strict: true, needsStudy: true });
    expect(getTask("ask_papers")!.tools).not.toContain("search_literature");
    expect(getTask("literature_summary")!.label).toBe("Summarise literature");
  });
  it("keeps a caveat about a saved paper, and drops a figure no paper gives", () => {
    const ev = newEvidence(); ev.refs.set("r1", { id: "r1", title: "T", authors: [], year: 2020, abstract: "We screened 412 adults." });
    const v = verifyFinalAnswer({ summary: "s", blocks: [], suggested_searches: [], caveats: ["Only 412 adults.", "Others report 60%."] }, ev, []);
    expect(onlyConfirmed(v, ev, "none").caveats).toEqual(["Only 412 adults."]);
    expect(onlyConfirmed(v, ev, "none").summary).toBe("none");
  });
});

describe("correcting an answer before anything is removed", () => {
  const ev = newEvidence(); ev.papers.set("pubmed:1", paper(1));
  const raw = (blocks: FinalAnswer["blocks"], summary = "Prevalence was 18.4%."): FinalAnswer => ({ summary, blocks, suggested_searches: [], caveats: [] });
  it("names the statement, and the figure or quote that fails", () => {
    expect(reviewStrict(raw([block("Prevalence was 18.4%.")]), ev, [])).toBeNull();
    expect(reviewStrict(raw([block("Prevalence was 28.4%.")]), ev, [])).toMatch(/Block 1 .*28\.4 not found/);
    expect(reviewStrict(raw([block("High.", [src({ quote: "made up words here" })])]), ev, [])).toMatch(/no quote was found/);
    expect(reviewStrict(raw([block("Prevalence was 18.4%.")], "It is 35%."), ev, [])).toMatch(/The summary: 35/);
  });
  it("keeps the sentences of a summary that the papers support", () => {
    expect(strict([block("Prevalence was 18.4%.")], "Prevalence was 18.4% in one hospital. Across Africa it is 35%.").summary).toBe("Prevalence was 18.4% in one hospital.");
  });
});
