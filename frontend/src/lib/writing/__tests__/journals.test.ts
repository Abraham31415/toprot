import { describe, expect, it } from "vitest";
import index from "@/lib/csl/style-index.json";
import { DEFAULT_LAYOUT } from "../layout";
import { getJournal, journalFit, JOURNALS, missingSections, sectionNodes, submissionLayout } from "../journals";
import type { Doc, DocNode } from "../doc";

const t = (text: string): DocNode => ({ type: "text", text });
const p = (text: string): DocNode => ({ type: "paragraph", content: [t(text)] });
const h = (text: string, level = 1): DocNode => ({ type: "heading", attrs: { level }, content: [t(text)] });
const words = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(" ");

describe("journal profiles", () => {
  it("has 30 journals with unique ids and official CSL style ids", () => {
    const ids = new Set(index.styles.map((s) => String(s[0])));
    expect(JOURNALS).toHaveLength(30);
    expect(new Set(JOURNALS.map((j) => j.id)).size).toBe(30);
    // "plos" is bundled with the site rather than listed as a journal style.
    for (const j of JOURNALS) expect(ids.has(j.styleId) || j.styleId === "plos", `${j.id}: ${j.styleId}`).toBe(true);
    for (const j of JOURNALS) expect(j.url).toMatch(/^https:\/\//);
  });

  it("switches export to a double-spaced, 12 pt submission layout and keeps the title page", () => {
    const l = submissionLayout({ ...DEFAULT_LAYOUT, lineSpacing: 1, size: 11, justify: true, titlePage: { author: "A" } });
    expect(l).toMatchObject({ lineSpacing: 2, size: 12, justify: false, titlePage: { author: "A" } });
  });
});

describe("journal fit", () => {
  const nejm = getJournal("nejm")!;
  const doc: Doc = { type: "doc", content: [
    p("A title"),
    h("Abstract"), h("Background", 2), p(words(100)), h("Methods", 2), p(words(100)), h("Results", 2), p(words(80)),
    h("Introduction"), p(words(1000)),
    h("Methods"), h("Statistical analysis", 2), p(words(1000)),
    h("Results"), p(words(500)), { type: "table", content: [] },
    h("Discussion"), p(words(400)),
    h("Acknowledgements"), p(words(300)),
  ] };

  it("counts the abstract and main text separately and finds missing abstract headings", () => {
    const fit = new Map(journalFit(doc, nejm, 45).map((f) => [f.id, f]));
    expect(fit.get("abstract")).toMatchObject({ status: "over", detail: "280 of 250 words: 30 over." });
    expect(fit.get("abstract-headings")).toMatchObject({ status: "missing" });
    expect(fit.get("abstract-headings")?.detail).toContain("Conclusions");
    expect(fit.get("words")).toMatchObject({ status: "over", detail: "2,900 of 2,700 words: 200 over." });
    expect(fit.get("references")).toMatchObject({ status: "over" });
    expect(fit.get("displays")).toMatchObject({ status: "ok", detail: "1 of 5." });
  });

  it("checks keywords and BMC's declarations, and builds the missing headings", () => {
    const bmc = getJournal("bmc-public-health")!;
    const withKw: Doc = { type: "doc", content: [...doc.content.slice(0, 8), p("Keywords: malaria; children; Uganda"), ...doc.content.slice(8)] };
    const fit = new Map(journalFit(withKw, bmc, 10).map((f) => [f.id, f]));
    expect(fit.get("keywords")).toMatchObject({ status: "ok", detail: "3 keywords (3 to 10 asked for)." });
    expect(fit.get("words")?.status).toBe("unknown");
    expect(fit.get("section:Declarations")?.status).toBe("missing");
    const nodes = sectionNodes(missingSections(withKw, bmc));
    expect(nodes[0]).toEqual(h("Declarations"));
    expect(nodes.filter((n) => n.type === "heading" && n.attrs?.level === 2)).toHaveLength(7);
    const done: Doc = { type: "doc", content: [...withKw.content, ...nodes] };
    expect(missingSections(done, bmc)).toEqual([]);
  });

  it("finds abstract headings written as labels inside one paragraph", () => {
    const one: Doc = { type: "doc", content: [h("Abstract"), p("Background: Little is known. Methods: A survey. Results: Most had it. Conclusions: Screen more.")] };
    const fit = new Map(journalFit(one, nejm, 0).map((f) => [f.id, f]));
    expect(fit.get("abstract-headings")?.status).toBe("ok");
    const partial: Doc = { type: "doc", content: [h("Abstract"), p("Background: Little is known. We used methods: a survey.")] };
    expect(new Map(journalFit(partial, nejm, 0).map((f) => [f.id, f])).get("abstract-headings")?.detail).toMatch(/^Missing: Methods, Results, Conclusions/);
  });

  it("accepts a section under one of its other names", () => {
    const bmj = getJournal("bmj")!;
    expect(missingSections({ type: "doc", content: [h("What is already known on this topic")] }, bmj)).toEqual([]);
    expect(missingSections({ type: "doc", content: [h("Introduction")] }, bmj)).toHaveLength(1);
  });
});
