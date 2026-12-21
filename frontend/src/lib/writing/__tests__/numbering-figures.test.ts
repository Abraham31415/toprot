import { describe, expect, it } from "vitest";
import { numberTables } from "../numbering";
import { validateDoc, type Doc, type DocNode } from "../doc";
import { renderPrintDocument } from "../html";

const table: DocNode = { type: "table", content: [{ type: "tableRow", content: [{ type: "tableCell", attrs: { colspan: 1, rowspan: 1 }, content: [{ type: "paragraph", content: [{ type: "text", text: "x" }] }] }] }] };
const bold = (t: string): DocNode => ({ type: "paragraph", content: [{ type: "text", text: t, marks: [{ type: "bold" }] }] });
const plain = (n: DocNode): string => n.text ?? (n.content ?? []).map(plain).join("");

describe("table numbering", () => {
  it("numbers tables in order, on their bold title or on a line of its own", () => {
    const doc: Doc = { type: "doc", content: [bold("Baseline characteristics"), table, { type: "paragraph", content: [{ type: "text", text: "Some text." }] }, table, bold("Table 7: kept as written"), table] };
    const out = numberTables(doc).content.map(plain);
    expect(out).toEqual(["Table 1. Baseline characteristics", "x", "Some text.", "Table 2.", "x", "Table 7: kept as written", "x"]);
  });
  it("shows in the printed document", () => {
    const html = renderPrintDocument({ type: "doc", content: [bold("Outcomes"), table] }, null, { title: "Paper" });
    expect(html).toContain("Table 1. ");
    expect(html).toContain("Outcomes");
  });
});

describe("linked figures", () => {
  const path = "00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-000000000002/00000000-0000-4000-8000-000000000003.png";
  it("keep their chart, version and lost mark, and drop anything else", () => {
    const d = validateDoc({ type: "doc", content: [{ type: "figure", attrs: { path, caption: "Figure", linkedChart: "00000000-0000-4000-8000-0000000000aa", chartVersion: 3, linkLost: true, evil: "x" } }] });
    expect(d.content[0].attrs).toEqual({ path, alt: "", caption: "Figure", width: 600, height: 400, linkedChart: "00000000-0000-4000-8000-0000000000aa", chartVersion: 3, linkLost: true });
    const plainFig = validateDoc({ type: "doc", content: [{ type: "figure", attrs: { path, linkedChart: "not-a-uuid", chartVersion: 5 } }] });
    expect(plainFig.content[0].attrs).not.toHaveProperty("linkedChart");
    expect(plainFig.content[0].attrs).not.toHaveProperty("chartVersion");
  });
});
