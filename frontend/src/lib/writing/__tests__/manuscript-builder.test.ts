import { describe, expect, it } from "vitest";
import { chapterKind, cutArticle, moveFigures, partWords } from "../cut-article";
import { buildTemplateDoc, getTemplate, templateForStudy } from "../templates";
import { validateDoc, type Doc, type DocNode } from "../doc";

const h = (text: string, level = 1): DocNode => ({ type: "heading", attrs: { level }, content: [{ type: "text", text }] });
const p = (text: string): DocNode => ({ type: "paragraph", content: [{ type: "text", text }] });
const plain = (n: DocNode): string => n.text ?? (n.content ?? []).map(plain).join("");
const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("chapter kinds", () => {
  it("read the chapter's words", () => {
    expect(chapterKind("Chapter 4: Findings")).toBe("results");
    expect(chapterKind("Chapter 5: Discussion of findings")).toBe("discussion");
    expect(chapterKind("Chapter 3: Research methodology")).toBe("methods");
    expect(chapterKind("Chapter 6: Conclusions, implications and recommendations")).toBe("conclusion");
    expect(chapterKind("Chapter 1: Introduction")).toBe("introduction");
    expect(chapterKind("Chapter 2: Literature review")).toBeNull();
    expect(chapterKind("Abstract")).toBe("abstract");
  });
});

describe("a manuscript cut from the report", () => {
  const table: DocNode = { type: "table", attrs: { linkedAnalysis: U(9), linkedTable: 0 }, content: [{ type: "tableRow", content: [{ type: "tableCell", attrs: { colspan: 1, rowspan: 1 }, content: [p("42")] }] }] };
  const figPath = `${U(1)}/${U(2)}/${U(3)}.png`;
  const report: Doc = { type: "doc", content: [
    h("Declaration"), p("I declare this is my work."),
    h("Abstract"), p("Cataract was common."),
    h("Chapter 1: Introduction"), h("Background to the study", 2), p("Cataract is the leading cause of blindness."),
    h("Chapter 2: Literature review"), p("Many studies."),
    h("Chapter 3: Research methodology"), h("Research design", 2), p("A cross-sectional study was done."),
    h("Chapter 4: Findings"), p("Table below."), table, { type: "figure", attrs: { path: figPath, caption: "Ages", linkedChart: U(7), chartVersion: 2 } },
    h("Chapter 5: Discussion of findings"), p("Our prevalence was higher."),
    h("Appendices"), p("Consent form."),
  ] };

  it("fills each main heading with the matching chapter and keeps links", () => {
    const r = cutArticle(report, getTemplate("original_article").sections);
    const texts = r.doc.content.map(plain);
    expect(texts.slice(0, 2)).toEqual(["Abstract", "Cataract was common."]);
    const i = texts.indexOf("Introduction");
    expect(texts.slice(i, i + 3)).toEqual(["Introduction", "Background to the study", "Cataract is the leading cause of blindness."]);
    // The template's own subheading under Introduction is replaced by the chapter's.
    expect(texts).not.toContain("Aim and objectives");
    expect(r.doc.content.find((n) => n.type === "table")?.attrs).toEqual({ linkedAnalysis: U(9), linkedTable: 0 });
    expect(r.doc.content.find((n) => n.type === "figure")?.attrs?.linkedChart).toBe(U(7));
    expect(texts).toContain("Conclusion");
    expect(r.leftOut).toEqual(["Declaration", "Chapter 2: Literature review", "Appendices"]);
  });

  it("gives the new article its own copies of the figures", () => {
    const r = cutArticle(report, getTemplate("original_article").sections);
    const moved = moveFigures(r.doc, U(2), U(5));
    expect(moved.copies).toEqual([{ from: figPath, to: `${U(1)}/${U(5)}/${U(3)}.png` }]);
    expect(() => validateDoc(moved.doc, U(5))).not.toThrow();
    expect(partWords(moved.doc).find((x) => x.title === "Discussion")?.words).toBe(4);
  });
});

describe("straight to manuscript", () => {
  it("suggests the narrative review template and builds it", () => {
    expect(templateForStudy("Narrative review", "draft")).toBe("narrative_review");
    expect(templateForStudy("Case report", "draft")).toBe("case_report");
    expect(() => validateDoc(buildTemplateDoc("narrative_review"))).not.toThrow();
  });
});

describe("chapter kinds with chapter numbers in words or Roman numerals", () => {
  it("read the chapter's words after the number", () => {
    expect(chapterKind("CHAPTER ONE: INTRODUCTION")).toBe("introduction");
    expect(chapterKind("Chapter four: Results")).toBe("results");
    expect(chapterKind("Chapter IV: Findings")).toBe("results");
    expect(chapterKind("Chapter Ten - Conclusions")).toBe("conclusion");
  });
  it("fill the article's Introduction and Results from such chapters", () => {
    const src: Doc = { type: "doc", content: [h("CHAPTER ONE: INTRODUCTION"), p("Cataract is common."), h("CHAPTER FOUR: RESULTS"), p("Of 300 participants, 42% had cataract.")] };
    const cut = cutArticle(src, getTemplate("original_article").sections);
    expect(cut.leftOut).toEqual([]);
    expect(cut.used).toHaveLength(2);
  });
});
