import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { renderDocument, type Locales } from "@/lib/csl/engine";
import { formatManuscript } from "@/lib/writing/format";
import { toCslItem } from "@/lib/refs/convert";
import type { Doc, DocNode } from "@/lib/writing/doc";

// A citation whose reference was deleted from the project, before other citations: citeproc never registered it, so it must
// not be passed back as an earlier citation (that made every later cluster throw and all formatting and exports fail).

const pub = path.resolve(__dirname, "../../../../public/csl");
const xml = (id: string) => readFileSync(path.join(pub, "styles", `${id}.csl`), "utf8");
const LOCALES: Locales = { "en-US": readFileSync(path.join(pub, "locales/locales-en-US.xml"), "utf8") };
const A = "11111111-1111-4111-8111-111111111111", B = "22222222-2222-4222-8222-222222222222", GONE = "99999999-9999-4999-8999-999999999999";
const items = [
  toCslItem({ type: "article-journal", title: "Vitamin A", authors: [{ family: "Smith", given: "J." }], journal: "Lancet", year: 2020 }, A),
  toCslItem({ type: "article-journal", title: "Malaria", authors: [{ family: "Jones", given: "B." }], journal: "BMJ", year: 2018 }, B),
];
const cite = (id: string): DocNode => ({ type: "citation", attrs: { items: [{ id }] } });
const doc: Doc = { type: "doc", content: [
  { type: "paragraph", content: [{ type: "text", text: "Deleted ref " }, cite(GONE), { type: "text", text: " then " }, cite(A), { type: "text", text: " and " }, cite(B)] },
] };

describe("a citation to a deleted reference before other citations", () => {
  for (const id of ["apa", "elsevier-vancouver"]) {
    it(`formatManuscript still formats the other citations (${id})`, () => {
      const f = formatManuscript(doc, items, { id: `missing-${id}`, xml: xml(id), locales: LOCALES }, { reuse: false });
      expect(f.labels[0]).toBe("");
      expect(f.labels[1]).not.toBe("");
      expect(f.labels[2]).not.toBe("");
      expect(f.missing).toEqual([GONE]);
      expect(f.labels[1]).not.toBe(f.labels[2]);
    });
  }
  it("the citation tool (renderDocument) keeps an unknown key visible and formats the rest", () => {
    const d = renderDocument("One [@nobody]. Two [@a].", [toCslItem({ type: "article-journal", title: "T", authors: [{ family: "Smith", given: "J." }], journal: "L", year: 2020 }, "a")], xml("apa"), LOCALES);
    expect(d.missing).toEqual(["nobody"]);
    expect(d.text).toContain("(Smith, 2020)");
  });
});
