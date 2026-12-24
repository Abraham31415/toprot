import { describe, expect, it } from "vitest";
import { Packer } from "docx";
import { unzipSync, strFromU8 } from "fflate";
import { buildDocx } from "../docx";
import { renderPrintDocument } from "../html";
import { DEFAULT_LAYOUT, cleanLayout, type Layout } from "../layout";
import type { Doc } from "../doc";

const doc: Doc = { type: "doc", content: [
  { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Introduction" }] },
  { type: "paragraph", content: [{ type: "text", text: "Cataract is the leading cause of blindness." }] },
] };
const xmlOf = async (layout?: Layout) => {
  const files = unzipSync(new Uint8Array(await Packer.toBuffer(await buildDocx(doc, null, { title: "Cataract in Kampala", layout }))));
  return { doc: strFromU8(files["word/document.xml"]), styles: strFromU8(files["word/styles.xml"]), settings: strFromU8(files["word/settings.xml"]) };
};

describe("export layout", () => {
  it("keeps the previous export unchanged by default", async () => {
    const x = await xmlOf();
    expect(x.styles).toContain('w:ascii="Times New Roman"');
    expect(x.styles).toMatch(/<w:sz w:val="24"\/>/);
    expect(x.styles).toContain('w:line="360"');
    expect(x.doc).toContain('w:left="1247"');
    expect(x.doc).not.toContain("instrText");
  });

  it("applies font, size, spacing, margins, justification, a title page and a table of contents", async () => {
    const l: Layout = { ...DEFAULT_LAYOUT, font: "Arial", size: 11, lineSpacing: 2, margins: "binding", justify: true, toc: true,
      titlePage: { author: "Nduhukire Abraham", statement: "A dissertation submitted in partial fulfilment of the requirements for the award of a Master of Medicine.", institution: "Makerere University", date: "December 2026" } };
    const x = await xmlOf(l);
    expect(x.styles).toContain('w:ascii="Arial"');
    expect(x.styles).toMatch(/<w:sz w:val="22"\/>/);
    expect(x.styles).toContain('w:line="480"');
    expect(x.doc).toContain('w:left="2160"');
    expect(x.doc).toContain('w:jc w:val="both"');
    expect(x.doc).toContain("Nduhukire Abraham");
    expect(x.doc).toContain("Makerere University");
    expect(x.doc).toContain('w:type="page"');
    expect(x.doc).toContain("TOC \\h \\o &quot;1-3&quot;");
    expect(x.settings).toContain("w:updateFields");
  });

  it("uses the same settings for the PDF print view", () => {
    const html = renderPrintDocument(doc, null, { title: "T <x>", layout: { ...DEFAULT_LAYOUT, font: "Georgia", size: 11, justify: true, titlePage: { author: "A <b>" } } });
    expect(html).toContain('font-family: "Georgia"');
    expect(html).toContain("font-size: 11pt");
    expect(html).toContain("text-align: justify");
    expect(html).toContain('<p class="author">A &lt;b&gt;</p>');
    expect(html).not.toContain('<h1 class="title">');
  });

  it("reads a stored layout safely", () => {
    expect(cleanLayout(null)).toEqual(DEFAULT_LAYOUT);
    const l = cleanLayout({ font: "Comic Sans", size: 14, lineSpacing: 2, margins: "binding", justify: "yes", toc: true, titlePage: { author: "  A   B ", extra: 1 } });
    expect(l).toMatchObject({ font: "Times New Roman", size: 12, lineSpacing: 2, margins: "binding", justify: false, toc: true });
    expect(l.titlePage).toEqual({ author: "A B", statement: "", institution: "", supervisors: "", date: "" });
  });

  it("puts the author's affiliation and iD and each co-author on the title page", async () => {
    const l: Layout = { ...DEFAULT_LAYOUT, titlePage: { author: "Nduhukire Abraham", affiliation: "Department of Ophthalmology, Makerere University", orcid: "0000-0002-1825-0097",
      coAuthors: [{ name: "Josiah <Carberry>", orcid: "0000-0001-5109-3700", affiliation: "Brown University" }, { name: "" }, { name: "Ann Lee" }] } };
    const x = await xmlOf(l);
    expect(x.doc).toContain("Department of Ophthalmology, Makerere University");
    expect(x.doc).toContain("ORCID iD: https://orcid.org/0000-0002-1825-0097");
    expect(x.doc).toContain("Josiah &lt;Carberry&gt;");
    expect(x.doc).toContain("ORCID iD: https://orcid.org/0000-0001-5109-3700");
    expect(x.doc).toContain("Ann Lee");
    const html = renderPrintDocument(doc, null, { title: "T", layout: l });
    expect(html).toContain('<p class="author">Josiah &lt;Carberry&gt;</p><p class="affiliation">Brown University</p>');
    expect(html.match(/class="author-block"/g)).toHaveLength(3);
  });

  it("keeps only valid co-author rows and iDs from a stored layout", () => {
    const l = cleanLayout({ titlePage: { author: "A", affiliation: " X  Y ", orcid: "0000-0002-1825-0098", coAuthors: [{ name: " B ", orcid: "0000-0001-5109-3700" }, { name: "C", orcid: "bad" }, "junk", ...Array(40).fill({ name: "D" })] } });
    expect(l.titlePage?.affiliation).toBe("X Y");
    expect(l.titlePage?.orcid).toBeUndefined();
    expect(l.titlePage?.coAuthors?.slice(0, 3)).toEqual([{ name: "B", orcid: "0000-0001-5109-3700" }, { name: "C" }, { name: "" }]);
    expect(l.titlePage?.coAuthors).toHaveLength(30);
  });
});
