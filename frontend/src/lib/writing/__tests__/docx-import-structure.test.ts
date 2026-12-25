import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { Document, HeadingLevel, LevelFormat, Packer, Paragraph, Table, TableCell, TableRow } from "docx";
import { docxToDoc } from "../docx-import";
import type { DocNode } from "../doc";

const build = async (children: (Paragraph | Table)[]) => new Uint8Array(await Packer.toBuffer(new Document({
  numbering: { config: [{ reference: "nums", levels: [{ level: 0, format: LevelFormat.DECIMAL, text: "%1." }] }] },
  sections: [{ children }],
})));
const text = (n: DocNode): string => n.text ?? (n.content ?? []).map(text).join("");
const c = (t: string, o: { rowSpan?: number } = {}) => new TableCell({ children: [new Paragraph(t)], ...o });

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const rawDocx = (bodyXml: string) => zipSync({
  "[Content_Types].xml": strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'),
  "word/document.xml": strToU8(`<?xml version="1.0" encoding="UTF-8"?><w:document ${W}><w:body>${bodyXml}</w:body></w:document>`),
});
const run = (inner: string) => `<w:r>${inner}</w:r>`;
const t = (s: string) => run(`<w:t xml:space="preserve">${s}</w:t>`);

describe("Word tables with a vertically merged cell", () => {
  it("the merged cell spans its rows, so every value stays under its own column", async () => {
    const bytes = await build([new Table({ rows: [
      new TableRow({ children: [c("Group"), c("Sex"), c("n")] }),
      new TableRow({ children: [c("Cases", { rowSpan: 2 }), c("M"), c("10")] }),
      new TableRow({ children: [c("F"), c("12")] }),
    ] })]);
    const rows = docxToDoc(bytes).doc.content.find((n) => n.type === "table")!.content!;
    expect(rows[1].content![0].attrs?.rowspan).toBe(2);
    expect(rows[2].content!.map(text)).toEqual(["F", "12"]);
  });
  it("tracks the grid column through a horizontally merged cell", () => {
    const tc = (s: string, pr = "") => `<w:tc><w:tcPr>${pr}</w:tcPr><w:p>${t(s)}</w:p></w:tc>`;
    const d = docxToDoc(rawDocx(`<w:tbl>
      <w:tr>${tc("Wide", '<w:gridSpan w:val="2"/>')}${tc("Merged", '<w:vMerge w:val="restart"/>')}</w:tr>
      <w:tr>${tc("a")}${tc("b")}${tc("", "<w:vMerge/>")}</w:tr>
      <w:tr>${tc("c")}${tc("d")}${tc("e")}</w:tr>
    </w:tbl>`)).doc;
    const rows = d.content.find((n) => n.type === "table")!.content!;
    expect(rows[0].content![1].attrs?.rowspan).toBe(2);
    expect(rows[1].content!.map(text)).toEqual(["a", "b"]);
    expect(rows[2].content!.map(text)).toEqual(["c", "d", "e"]);
  });
});

describe("text in a table cell", () => {
  it("keeps a cell whose paragraph uses a heading style", async () => {
    const bytes = await build([new Table({ rows: [
      new TableRow({ children: [new TableCell({ children: [new Paragraph({ text: "Characteristic", heading: HeadingLevel.HEADING_3 })] }), c("Value")] }),
      new TableRow({ children: [c("Age"), c("34")] }),
    ] })]);
    const table = docxToDoc(bytes).doc.content.find((n) => n.type === "table")!;
    expect(table.content![0].content!.map(text)).toEqual(["Characteristic", "Value"]);
    expect(table.content![0].content![0].content![0].type).toBe("paragraph");
  });
});

describe("numbered list interrupted by a paragraph", () => {
  it("continues the numbering after the interruption", async () => {
    const bytes = await build([
      new Paragraph({ text: "Recruit", numbering: { reference: "nums", level: 0 } }),
      new Paragraph({ text: "Consent", numbering: { reference: "nums", level: 0 } }),
      new Paragraph("Consent is taken in Luganda or English."),
      new Paragraph({ text: "Examine", numbering: { reference: "nums", level: 0 } }),
    ]);
    const lists = docxToDoc(bytes).doc.content.filter((n) => n.type === "orderedList");
    expect(lists).toHaveLength(2);
    expect(lists[0].attrs?.start ?? 1).toBe(1);
    expect(lists[1].attrs?.start).toBe(3);
  });
});

describe("special characters in Word runs", () => {
  it("keeps a non-breaking hyphen as a hyphen and drops an optional hyphen", () => {
    const d = docxToDoc(rawDocx(`<w:p>${t("loss to follow")}${run("<w:noBreakHyphen/>")}${t("up, oph")}${run("<w:softHyphen/>")}${t("thalmology")}</w:p>`)).doc;
    expect(text(d)).toBe("loss to follow-up, ophthalmology");
  });
  it("reads Symbol-font characters (Insert > Symbol) instead of turning them into bullets", () => {
    const sym = (font: string, code: string) => run(`<w:sym w:font="${font}" w:char="${code}"/>`);
    const d = docxToDoc(rawDocx(`<w:p>${t("Age 34 ")}${sym("Symbol", "F0B1")}${t(" 6, p ")}${sym("Symbol", "F0A3")}${t(" 0.05, ")}${sym("Symbol", "F061")}${sym("Symbol", "F06D")}${sym("Symbol", "F057")}${t(" ")}${sym("Wingdings", "F0FC")}${t(" ")}${sym("Arial", "F041")}</w:p>`)).doc;
    expect(text(d)).toBe("Age 34 ± 6, p ≤ 0.05, αμΩ ✓ A");
  });
});
