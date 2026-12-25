import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { Packer } from "docx";
import { unzipSync, strFromU8 } from "fflate";
import { bibEntryHtml, buildDocx } from "../docx";
import { formatManuscript } from "../format";
import { renderBody } from "../html";
import { toCslItem } from "../../refs/convert";
import type { Locales } from "../../csl/engine";
import type { Doc, DocNode } from "../doc";

const pub = path.resolve(__dirname, "../../../../public/csl");
const xml = (id: string) => readFileSync(path.join(pub, "styles", `${id}.csl`), "utf8");
const LOCALES: Locales = { "en-US": readFileSync(path.join(pub, "locales/locales-en-US.xml"), "utf8") };
const A = "11111111-1111-4111-8111-111111111111";
const items = [toCslItem({ type: "article-journal", title: "Vitamin A supplementation", authors: [{ family: "Smith", given: "J." }], journal: "Lancet", year: 2020, volume: "12", pages: "45-67" }, A)];
const cited: Doc = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Text " }, { type: "citation", attrs: { items: [{ id: A }] } }] }] };

const wordFiles = async (doc: Doc, fmt: Parameters<typeof buildDocx>[1]) => unzipSync(new Uint8Array(await Packer.toBuffer(await buildDocx(doc, fmt, { title: "T" }))));
const wordText = (files: Record<string, Uint8Array>) => [...strFromU8(files["word/document.xml"]).matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join("");

describe("reference list in the Word export", () => {
  for (const s of ["elsevier-vancouver", "ieee", "nature", "american-medical-association", "the-lancet", "plos", "bmj", "apa"]) {
    it(`keeps a numbered style's number apart from the entry, with no leading whitespace (${s})`, async () => {
      const fmt = formatManuscript(cited, items, { id: `bib-word-${s}`, xml: xml(s), locales: LOCALES }, { reuse: false });
      const t = wordText(await wordFiles(cited, fmt));
      const after = t.slice(t.indexOf("References") + "References".length);
      expect(after).toMatch(/^\S/);
      expect(after).not.toMatch(/^\[?1\]?\.?[A-Z]/);
      expect(after).toContain("Smith");
    });
  }
  it("bibEntryHtml drops indentation whitespace and spaces the number from the entry", () => {
    const html = '<div class="csl-entry">\n    <div class="csl-left-margin">[1]</div><div class="csl-right-inline">Smith J. Title.</div>\n  </div>\n';
    expect(bibEntryHtml(html)).toBe('<div class="csl-entry"><div class="csl-left-margin">[1] </div><div class="csl-right-inline">Smith J. Title.</div></div>');
  });
});

const li = (t: string): DocNode => ({ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: t }] }] });

describe("numbered list that starts at another number", () => {
  const doc: Doc = { type: "doc", content: [{ type: "orderedList", attrs: { start: 4 }, content: [li("Fourth step"), li("Fifth step")] }] };
  it("print/PDF keeps the start number", () => {
    expect(renderBody(doc, null, { title: "T" })).toContain('<ol start="4">');
  });
  it("Word keeps the start number too", async () => {
    const numbering = strFromU8((await wordFiles(doc, null))["word/numbering.xml"]);
    expect(numbering).toMatch(/<w:start w:val="4"\/>/);
  });
});
