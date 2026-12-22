import { describe, expect, it } from "vitest";
import { parseEnw } from "../enw";
import { cleanAccepted, proposalFor, sameWork, type IdRow } from "../identifiers";
import { repointCitations, type Doc } from "@/lib/writing/doc";

const ENW = `%0 Journal Article
%T Prevalence of diabetic retinopathy in
Kampala: a cross-sectional study
%A Nduhukire, Abraham
%A Smith, J. A.
%J BMC Ophthalmology
%D 2024
%V 24
%N 3
%P 101-109
%R 10.1186/S12886-024-01234-5
%M 38123456
%U https://example.org/paper
%K retinopathy; diabetes
%X An abstract.
%@ 1471-2415

%0 Book Section
%T Cataract surgery
%A Jones, B.
%B Textbook of Ophthalmology
%I Elsevier
%D 2020

%0 Journal Article
%A No Title`;

describe("EndNote .enw import", () => {
  it("reads journal articles, wrapped lines, identifiers and keywords", () => {
    const { refs, warnings } = parseEnw(ENW);
    expect(refs).toHaveLength(2);
    expect(warnings).toEqual(["Skipped record 3: it has no title."]);
    const a = refs[0];
    expect(a.type).toBe("article-journal");
    expect(a.title).toBe("Prevalence of diabetic retinopathy in Kampala: a cross-sectional study");
    expect(a.authors.map((p) => p.family)).toEqual(["Nduhukire", "Smith"]);
    expect(a.journal).toBe("BMC Ophthalmology");
    expect([a.year, a.volume, a.issue]).toEqual([2024, "24", "3"]);
    expect(a.doi).toBe("10.1186/s12886-024-01234-5");
    expect(a.pmid).toBe("38123456");
    expect(a.keywords).toEqual(["retinopathy", "diabetes"]);
    expect(a.issn).toBe("1471-2415");
    expect(refs[1]).toMatchObject({ type: "chapter", containerTitle: "Textbook of Ophthalmology", publisher: "Elsevier", year: 2020 });
  });
  it("explains an empty file", () => {
    expect(parseEnw("hello").warnings[0]).toMatch(/EndNote \.enw/);
  });
});

const row = (o: Partial<IdRow> = {}): IdRow => ({ id: "11111111-1111-4111-8111-111111111111", title: "Prevalence of diabetic retinopathy in Kampala", year: 2024, authors: [{ family: "Nduhukire", given: "A" }], doi: null, pmid: null, ...o });

describe("matching a missing DOI or PubMed ID", () => {
  it("accepts only nearly the same title, a year within one, and the same first author", () => {
    const w = { title: "Prevalence of Diabetic Retinopathy in Kampala.", year: 2023, authors: [{ family: "Nduhukire", given: "Abraham" }] };
    expect(sameWork(row(), w)).toBe(true);
    expect(sameWork(row(), { ...w, year: 2020 })).toBe(false);
    expect(sameWork(row(), { ...w, authors: [{ family: "Okello" }] })).toBe(false);
    expect(sameWork(row(), { ...w, title: "Prevalence of glaucoma in Kampala" })).toBe(false);
    expect(sameWork(row({ year: null }), w)).toBe(false);
  });
  it("proposes only what is missing, well-formed", () => {
    expect(proposalFor(row({ doi: "10.1/x" }), { title: "t", authors: [], doi: "10.9/other", pmid: "123" }, "identifier")).toEqual({ refId: row().id, title: row().title, pmid: "123", basis: "identifier" });
    expect(proposalFor(row(), { title: "t", authors: [], doi: "not a doi", pmid: "12ab" }, "title")).toBeNull();
  });
  it("cleans what the browser sends back", () => {
    expect(cleanAccepted([{ refId: row().id, doi: "https://doi.org/10.5555/ABC", pmid: "x" }, { refId: "nope", doi: "10.1/a" }, null])).toEqual([{ refId: row().id, doi: "10.5555/abc" }]);
    expect(cleanAccepted("x")).toEqual([]);
  });
});

describe("merging duplicates keeps citations", () => {
  const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const doc: Doc = { type: "doc", content: [
    { type: "paragraph", content: [{ type: "text", text: "x" }, { type: "citation", attrs: { items: [{ id: B, locator: "p. 4" }] } }] },
    { type: "paragraph", content: [{ type: "citation", attrs: { items: [{ id: A }, { id: B }, { id: C }] } }] },
  ] };
  it("points citations of the duplicate at the kept reference, once per citation", () => {
    const r = repointCitations(doc, new Set([B]), A);
    expect(r.changed).toBe(2);
    const cites = r.doc.content.flatMap((p) => (p.content ?? []).filter((n) => n.type === "citation").map((n) => n.attrs!.items));
    expect(cites).toEqual([[{ id: A, locator: "p. 4" }], [{ id: A }, { id: C }]]);
  });
  it("leaves a document that does not cite the duplicates untouched", () => {
    const r = repointCitations(doc, new Set(["dddddddd-dddd-4ddd-8ddd-dddddddddddd"]), A);
    expect(r.changed).toBe(0);
    expect(r.doc).toBe(doc);
  });
});
