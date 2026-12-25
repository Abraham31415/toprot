import { describe, expect, it } from "vitest";
import index from "@/lib/csl/style-index.json";
import { DEFAULT_LAYOUT } from "../layout";
import { articleTypeFor, getJournal, journalFit, JOURNALS, limitsFor, missingSections, sectionNodes, submissionLayout } from "../journals";
import type { Doc, DocNode } from "../doc";

const t = (text: string): DocNode => ({ type: "text", text });
const p = (text: string): DocNode => ({ type: "paragraph", content: [t(text)] });
const h = (text: string, level = 1): DocNode => ({ type: "heading", attrs: { level }, content: [t(text)] });
const words = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(" ");

describe("journal profiles", () => {
  it("has 37 journals with unique ids and official CSL style ids", () => {
    const ids = new Set(index.styles.map((s) => String(s[0])));
    expect(JOURNALS).toHaveLength(37);
    expect(new Set(JOURNALS.map((j) => j.id)).size).toBe(37);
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

describe("article types", () => {
  it("reads the article type from the Writing template", () => {
    expect(articleTypeFor("case_report")).toBe("case_report");
    expect(articleTypeFor("systematic_review")).toBe("review");
    expect(articleTypeFor("narrative_review")).toBe("review");
    expect(articleTypeFor("observational_article")).toBe("original");
    expect(articleTypeFor(null)).toBe("original");
  });

  it("gives each type its own limits, and none for a type the journal declines or has no limits for", () => {
    const jama = getJournal("jama-ophthalmology")!;
    expect(limitsFor(jama, "original")).toBe(jama);
    expect(limitsFor(jama, "case_report")).toMatchObject({ words: 600, references: 6, displays: 2 });
    expect(limitsFor(getJournal("eye")!, "case_report")).toBeNull();
    expect(getJournal("eye")!.declines?.case_report).toMatch(/invites/);
    expect(limitsFor(getJournal("bmj-case-reports")!, "original")).toBeNull();
    expect(limitsFor(getJournal("nejm")!, "review")).toBeNull();
    // Every declined type has its reason, and no journal both declines a type and holds limits for it.
    for (const j of JOURNALS) for (const [t, why] of Object.entries(j.declines ?? {})) {
      expect(why, `${j.id} ${t}`).toMatch(/\w/);
      if (t !== "original") expect(j.types?.[t as "case_report" | "review"], `${j.id} ${t}`).toBeUndefined();
    }
  });

  it("counts a case report's own sections as main text, but not its front and back matter", () => {
    const jama = getJournal("jama-ophthalmology")!;
    const report: Doc = { type: "doc", content: [
      h("Introduction"), p(words(100)), h("Case presentation"), p(words(400)), h("Discussion"), p(words(200)),
      h("Informed consent"), p(words(50)), h("References"), p(words(80)),
    ] };
    const fit = new Map(journalFit(report, limitsFor(jama, "case_report")!, 7, { type: "case_report" }).map((f) => [f.id, f]));
    expect(fit.get("words")).toMatchObject({ status: "over", detail: "700 of 600 words: 100 over." });
    expect(fit.get("references")).toMatchObject({ status: "over" });
    // No abstract is asked for, so none is reported missing.
    expect(fit.has("abstract")).toBe(false);
    // Read as original research, only the Introduction and Discussion count.
    expect(new Map(journalFit(report, jama, 0).map((f) => [f.id, f])).get("words")?.detail).toBe("300 of 3,000 words.");
  });

  it("checks the title length and open-ended keyword counts", () => {
    const jama = getJournal("jama-ophthalmology")!;
    const fit = (title: string) => new Map(journalFit({ type: "doc", content: [] }, jama, 0, { title }).map((f) => [f.id, f])).get("title");
    expect(fit("Short title")).toMatchObject({ status: "ok", detail: "11 of 100 characters, spaces included." });
    expect(fit("x".repeat(105))).toMatchObject({ status: "over" });
    expect(fit("  ")).toMatchObject({ status: "missing" });
    const meajo = getJournal("meajo")!;
    const kw = (line: string) => new Map(journalFit({ type: "doc", content: [p(line)] }, meajo, 0).map((f) => [f.id, f])).get("keywords");
    expect(kw("Keywords: glaucoma; Uganda")).toMatchObject({ status: "over", detail: "2 keywords (at least 3 asked for)." });
    expect(kw("Keywords: a; b; c; d; e; f; g; h; i; j; k; l")).toMatchObject({ status: "ok" });
  });
});
