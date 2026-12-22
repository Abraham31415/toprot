import { describe, expect, it } from "vitest";
import { buildQuery, candidatesFrom, cleanTopic, countryPattern, rowFrom, searchEuropePmc, type Paper } from "../find";

const author = (fullName: string, affiliation: string, orcid?: string) => ({
  fullName, authorId: orcid ? { type: "ORCID", value: orcid } : undefined, authorAffiliationDetailsList: { authorAffiliation: [{ affiliation }] },
});
const paper = (over: Partial<Paper> = {}): Paper => ({
  pmid: "39000001", doi: "10.1000/abc.1", title: "A cross-sectional study of glaucoma in rural clinics.", pubYear: "2025", journalInfo: { journal: { title: "Eye Health" } },
  authorList: { author: [
    author("Jane Doe", "Department of Ophthalmology, University of Toronto, Toronto, ON, Canada. Electronic address: jane.doe@utoronto.ca.", "0000-0002-1825-0097"),
    author("Ali Khan", "Department of Ophthalmology, University of Toronto, Toronto, Canada."),
    author("Sam Lee", "Moorfields, London, UK. Electronic address: sam.lee@ucl.ac.uk."),
  ] },
  ...over,
});

describe("query", () => {
  it("keeps topic words only and builds a dated, country-limited PubMed query", () => {
    expect(cleanTopic('glaucoma" OR AFF:"x') ).toBe("glaucoma OR AFF x");
    expect(buildQuery({ country: "US", topic: "maternal health", sinceYear: 2024 }))
      .toBe('(AFF:"USA" OR AFF:"United States" OR AFF:"U.S.A.") AND ("maternal" AND "health") AND FIRST_PDATE:[2024-01-01 TO 3000-12-31] AND SRC:MED');
  });
  it("matches country names as whole words", () => {
    expect(countryPattern("GB").test("Sydney, New South Wales, Australia")).toBe(false);
    expect(countryPattern("GB").test("Cardiff, Wales")).toBe(true);
    expect(countryPattern("IE").test("Belfast, Northern Ireland")).toBe(false);
    expect(countryPattern("IN").test("Indiana University, Indianapolis")).toBe(false);
    expect(countryPattern("CA").test("Toronto, Canada.")).toBe(true);
  });
});

describe("candidates", () => {
  it("keeps only authors whose own affiliation, in the chosen country, gives their address", () => {
    const c = candidatesFrom([paper()], "CA");
    expect(c).toEqual([expect.objectContaining({ email: "jane.doe@utoronto.ca", full_name: "Jane Doe", country: "CA", orcid: "0000-0002-1825-0097",
      institution: "Department of Ophthalmology, University of Toronto, Toronto, ON, Canada" })]);
    expect(c[0].papers).toEqual([{ title: "A cross-sectional study of glaucoma in rural clinics", journal: "Eye Health", year: "2025", url: "https://doi.org/10.1000/abc.1" }]);
    expect(candidatesFrom([paper()], "GB").map((x) => x.email)).toEqual(["sam.lee@ucl.ac.uk"]);
  });
  it("skips role addresses, affiliations listing two addresses and papers without a link, and merges an author's papers", () => {
    const shared = paper({ authorList: { author: [author("A B", "Toronto, Canada. a@x.ca; b@x.ca"), author("Info", "Toronto, Canada. info@clinic.ca")] } });
    expect(candidatesFrom([shared], "CA")).toEqual([]);
    expect(candidatesFrom([paper({ doi: undefined, pmid: undefined })], "CA")).toEqual([]);
    const second = paper({ doi: "10.1000/abc.2", title: "Second paper" });
    expect(candidatesFrom([paper(), second, paper()], "CA")[0].papers.map((p) => p.url)).toEqual(["https://doi.org/10.1000/abc.1", "https://doi.org/10.1000/abc.2"]);
  });
  it("makes an import row with the papers as verified facts and a dated note of where the address was found", () => {
    const row = rowFrom(candidatesFrom([paper()], "CA")[0], "2026-12-22");
    expect(row).toMatchObject({ lawful_basis: "legitimate_interest", position: "biomedical_researcher", profile_url: "https://orcid.org/0000-0002-1825-0097", consent_at: null,
      source_ref: "https://doi.org/10.1000/abc.1", basis_evidence: expect.stringContaining("found through Europe PMC on 2026-12-22") });
    expect(row.facts).toEqual([{ kind: "verified", category: "publication", source_url: "https://doi.org/10.1000/abc.1", text: 'Author of "A cross-sectional study of glaucoma in rural clinics" (Eye Health, 2025)' }]);
    expect(row.score).toBeGreaterThanOrEqual(60);
  });
});

describe("searchEuropePmc", () => {
  it("pages with the cursor until it has enough papers or the cursor stops moving", async () => {
    const calls: URL[] = [];
    const pages = [{ hitCount: 250, nextCursorMark: "c1", resultList: { result: Array.from({ length: 100 }, (_, i) => paper({ doi: `10.1000/p.${i}` })) } },
                   { hitCount: 250, nextCursorMark: "c1", resultList: { result: [paper({ doi: "10.1000/last" })] } }];
    const fake = (async (u: URL) => { calls.push(u); return new Response(JSON.stringify(pages[calls.length - 1])); }) as unknown as typeof fetch;
    const r = await searchEuropePmc({ country: "CA", topic: "glaucoma", sinceYear: 2025, maxPapers: 150 }, fake);
    expect(calls.map((u) => [u.searchParams.get("cursorMark"), u.searchParams.get("pageSize"), u.searchParams.get("resultType")])).toEqual([["*", "100", "core"], ["c1", "50", "core"]]);
    expect(r).toMatchObject({ papers: 101, hits: 250 });
    expect(r.candidates[0].papers).toHaveLength(3);
  });
  it("fails on an error answer", async () => {
    const fake = (async () => new Response("busy", { status: 503 })) as unknown as typeof fetch;
    await expect(searchEuropePmc({ country: "CA", topic: "glaucoma", sinceYear: 2025, maxPapers: 100 }, fake)).rejects.toThrow("europepmc_503");
  });
});
