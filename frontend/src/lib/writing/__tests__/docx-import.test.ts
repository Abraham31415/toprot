import { describe, expect, it } from "vitest";
import { zipSync, strToU8 } from "fflate";
import { Document, ExternalHyperlink, HeadingLevel, LevelFormat, Packer, Paragraph, Table, TableCell, TableRow, TextRun } from "docx";
import { docxToDoc, DocxImportError, headingLevel } from "../docx-import";
import type { DocNode } from "../doc";

async function build(children: (Paragraph | Table)[]): Promise<Uint8Array> {
  const doc = new Document({
    numbering: { config: [
      { reference: "nums", levels: [{ level: 0, format: LevelFormat.DECIMAL, text: "%1." }, { level: 1, format: LevelFormat.LOWER_LETTER, text: "%2)" }] },
      { reference: "dots", levels: [{ level: 0, format: LevelFormat.BULLET, text: "•" }] },
    ] },
    sections: [{ children }],
  });
  return new Uint8Array(await Packer.toBuffer(doc));
}
const text = (n: DocNode): string => n.text ?? (n.content ?? []).map(text).join("");

describe("Word into Writing", () => {
  it("keeps headings, formatting, links, lists and tables", async () => {
    const bytes = await build([
      new Paragraph({ text: "Visual outcomes after cataract surgery", heading: HeadingLevel.TITLE }),
      new Paragraph({ text: "Background", heading: HeadingLevel.HEADING_1 }),
      new Paragraph({ children: [new TextRun("Cataract is "), new TextRun({ text: "common", bold: true }), new TextRun({ text: " in Uganda", italics: true }), new TextRun({ text: "2", superScript: true })] }),
      new Paragraph({ children: [new ExternalHyperlink({ link: "https://who.int/blindness", children: [new TextRun("WHO report")] })] }),
      new Paragraph({ text: "Methods", heading: HeadingLevel.HEADING_2 }),
      new Paragraph({ text: "Recruit", numbering: { reference: "nums", level: 0 } }),
      new Paragraph({ text: "Adults", numbering: { reference: "nums", level: 1 } }),
      new Paragraph({ text: "Examine", numbering: { reference: "nums", level: 0 } }),
      new Paragraph({ text: "One point", numbering: { reference: "dots", level: 0 } }),
      new Table({ rows: [
        new TableRow({ children: [new TableCell({ children: [new Paragraph("Group")] }), new TableCell({ children: [new Paragraph("n")] })] }),
        new TableRow({ children: [new TableCell({ children: [new Paragraph("Cases")] }), new TableCell({ children: [new Paragraph("42")] })] }),
      ] }),
      new Paragraph(""),
      new Paragraph(""),
      new Paragraph("Last line."),
    ]);
    const r = docxToDoc(bytes);
    expect(r.title).toBe("Visual outcomes after cataract surgery");
    const [h1, p1, link, h2, ol, ul, table, ...rest] = r.doc.content;
    expect(h1).toEqual({ type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Background" }] });
    expect(p1.content).toEqual([
      { type: "text", text: "Cataract is " }, { type: "text", text: "common", marks: [{ type: "bold" }] },
      { type: "text", text: " in Uganda", marks: [{ type: "italic" }] }, { type: "text", text: "2", marks: [{ type: "superscript" }] },
    ]);
    expect(link.content?.[0]).toMatchObject({ text: "WHO report", marks: [{ type: "link", attrs: { href: "https://who.int/blindness" } }] });
    expect(h2.attrs?.level).toBe(2);
    expect(ol.type).toBe("orderedList");
    expect(ol.content?.map(text)).toEqual(["RecruitAdults", "Examine"]);
    expect(ol.content?.[0].content?.[1].type).toBe("orderedList");
    expect(ul.type).toBe("bulletList");
    expect(table.type).toBe("table");
    expect(table.content?.[0].content?.[0].type).toBe("tableHeader");
    expect(text(table.content![1])).toBe("Cases42");
    // Two empty paragraphs in a row become one.
    expect(rest.map((n) => text(n))).toEqual(["", "Last line."]);
    expect(r.words).toBeGreaterThan(10);
  });

  it("skips field codes and deleted text, keeps inserted text, and counts what it leaves out", () => {
    const xml = `<?xml version="1.0"?><w:document xmlns:w="w" xmlns:r="r"><w:body>
      <w:p><w:r><w:t xml:space="preserve">Seen in </w:t></w:r>
        <w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> ADDIN ZOTERO_ITEM CSL_CITATION {"x":1}</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>
        <w:r><w:t>(Okello 2021)</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>
        <w:del><w:r><w:delText>old</w:delText></w:r></w:del><w:ins><w:r><w:t xml:space="preserve"> and new</w:t></w:r></w:ins>
        <w:r><w:drawing/></w:r><w:r><w:footnoteReference w:id="1"/></w:r><w:r><w:commentReference w:id="0"/></w:r>
        <w:r><w:t xml:space="preserve"> &amp; more</w:t></w:r></w:p>
      <w:p><w:pPr><w:pStyle w:val="berschrift1"/></w:pPr><w:r><w:t>Ergebnisse</w:t></w:r></w:p>
    </w:body></w:document>`;
    const styles = `<?xml version="1.0"?><w:styles xmlns:w="w"><w:style w:styleId="berschrift1"><w:name w:val="heading 1"/></w:style></w:styles>`;
    const bytes = zipSync({ "word/document.xml": strToU8(xml), "word/styles.xml": strToU8(styles) });
    const r = docxToDoc(bytes);
    expect(text(r.doc.content[0])).toBe("Seen in (Okello 2021) and new & more");
    expect(r.doc.content[1]).toMatchObject({ type: "heading", attrs: { level: 1 } });
    expect(r.leftOut).toEqual({ pictures: 1, textBoxes: 0, footnotes: 1, comments: 1 });
  });

  it("refuses files that are not Word documents", () => {
    expect(() => docxToDoc(strToU8("not a zip"))).toThrow(DocxImportError);
    expect(() => docxToDoc(zipSync({ "hello.txt": strToU8("hi") }))).toThrow(/not a Word document/);
  });

  it("reads heading styles by name or id", () => {
    const styles = new Map([["Titel", "title"], ["x2", "heading 2"]]);
    expect(headingLevel("Titel", styles)).toBe(1);
    expect(headingLevel("x2", styles)).toBe(2);
    expect(headingLevel("Heading3", new Map())).toBe(3);
    expect(headingLevel("Heading9", new Map())).toBe(4);
    expect(headingLevel("Normal", new Map())).toBe(0);
  });
});
