import { describe, expect, it } from "vitest";
import { uncitedParagraphs } from "../checks";
import type { Doc, DocNode } from "../doc";

const h = (t: string, level = 1): DocNode => ({ type: "heading", attrs: { level }, content: [{ type: "text", text: t }] });
const words = (n: number, w = "word") => Array.from({ length: n }, () => w).join(" ");
const p = (t: string, cite = false): DocNode => ({ type: "paragraph", content: [{ type: "text", text: t }, ...(cite ? [{ type: "citation", attrs: { items: [{ id: "11111111-1111-4111-8111-111111111111" }] } }] : [])] });

describe("paragraphs that may need a citation", () => {
  it("flags long uncited paragraphs in introduction, literature review and discussion, including their subsections", () => {
    const doc: Doc = { type: "doc", content: [
      h("Introduction"), p(words(30, "cataract")), p(words(30), true), p(words(10)),
      h("Burden in Uganda", 2), p(words(26, "burden")),
      h("Methods"), p(words(40)),
      h("Chapter 2: Literature review"), p(words(25, "review")),
      h("Discussion"), { type: "blockquote", content: [p(words(30, "quoted"))] },
      { type: "protocolBlock", attrs: { field: "objectives" }, content: [p(words(40))] },
    ] };
    const r = uncitedParagraphs(doc);
    expect(r.map((x) => [x.block, x.section])).toEqual([[1, "Introduction"], [5, "Introduction"], [9, "Chapter 2: Literature review"], [11, "Discussion"]]);
    expect(r[0].excerpt.endsWith("...")).toBe(true);
    expect(r[0].words).toBe(30);
  });
  it("finds nothing in a document without those sections", () => {
    expect(uncitedParagraphs({ type: "doc", content: [h("Results"), p(words(60))] })).toEqual([]);
  });
});
