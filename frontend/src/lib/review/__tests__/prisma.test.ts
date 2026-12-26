import { describe, expect, it } from "vitest";
import { inReviewSet, mainReportOf, OTHER_TA_REASON, prismaCounts, prismaSvg, reviewSetOf, searchStrategyText, type ScreeningRow, type SearchRow } from "../prisma";

const searches: SearchRow[] = [
  { source: "PubMed", kind: "database", recordsIdentified: 120, resultsCount: 150 },
  { source: "OpenAlex", kind: "database", recordsIdentified: null, resultsCount: 80 },
  { source: "PubMed", kind: "database", recordsIdentified: 10, resultsCount: 10 },
  { source: "ClinicalTrials.gov", kind: "register", recordsIdentified: 5, resultsCount: 5 },
  { source: "Citation searching", kind: "other", recordsIdentified: 3, resultsCount: 3 },
];
const row = (i: number, ta: ScreeningRow["titleAbstract"], ft: ScreeningRow["fullText"] = null, reason = ""): ScreeningRow => ({ referenceId: `r${i}`, titleAbstract: ta, fullText: ft, reason });

describe("review set", () => {
  const refs = [{ id: "a", collectionId: "s1" }, { id: "b", collectionId: "s2" }, { id: "c", collectionId: "bg" }, { id: "d", collectionId: null }];
  it("is every reference when the review names no collection", () => {
    expect(reviewSetOf(refs, []).map((r) => r.id)).toEqual(["a", "b", "c", "d"]);
    expect(inReviewSet(null, [])).toBe(true);
    expect(inReviewSet("bg", [])).toBe(true);
  });
  it("is the references of every chosen collection, and only those", () => {
    expect(reviewSetOf(refs, ["s1", "s2"]).map((r) => r.id)).toEqual(["a", "b"]);
    expect(reviewSetOf(refs, ["s2"]).map((r) => r.id)).toEqual(["b"]);
    expect([inReviewSet("s1", ["s1", "s2"]), inReviewSet("s2", ["s1", "s2"]), inReviewSet("bg", ["s1", "s2"]), inReviewSet(null, ["s1"])]).toEqual([true, true, false, false]);
  });
  it("sizes the PRISMA set across several collections", () => {
    const set = reviewSetOf(refs, ["s1", "s2"]);
    const c = prismaCounts([{ source: "PubMed", kind: "database", recordsIdentified: 3, resultsCount: 3 }], [row(1, "exclude")], { duplicates: 1, automation: 0, other: 0 }, set.length);
    expect(c.warnings).toEqual(["1 record has not been screened yet."]);
  });
});

describe("PRISMA 2020 counts", () => {
  it("adds up identification, screening, retrieval, eligibility and inclusion from the researcher's own decisions", () => {
    const screening = [
      row(1, "exclude"), row(2, "exclude"), row(3, "include", "include"), row(4, "include", "exclude", "Wrong population"),
      row(5, "include", "exclude", "Wrong population"), row(6, "include", "exclude", "Wrong outcome"), row(7, "include", "not_retrieved"),
    ];
    const c = prismaCounts(searches, screening, { duplicates: 205, automation: 0, other: 3 }, 7);
    expect(c.databases).toEqual([{ source: "PubMed", n: 130 }, { source: "OpenAlex", n: 80 }]);
    expect([c.databasesTotal, c.registersTotal]).toEqual([210, 5]);
    expect(c.otherSources).toEqual([{ source: "Citation searching", n: 3 }]);
    expect([c.screened, c.excludedAtScreening, c.soughtForRetrieval, c.notRetrieved, c.assessed, c.included, c.reportsIncluded]).toEqual([7, 2, 5, 1, 4, 1, 1]);
    expect(c.excludedWithReasons).toEqual([{ reason: "Wrong population", n: 2 }, { reason: "Wrong outcome", n: 1 }]);
    expect(c.warnings).toHaveLength(1);
    expect(c.warnings[0]).toMatch(/no collection in the review is marked as found by other methods/);
    expect(prismaCounts(searches.filter((x) => x.kind !== "other"), screening, { duplicates: 205, automation: 0, other: 3 }, 7).warnings).toEqual([]);
  });

  it("counts records found by other methods in the second column, and studies reported in several papers once", () => {
    const screening = [
      row(1, "exclude"), row(2, "include", "include"), row(3, "include", "include"), row(4, "include", "exclude", "Wrong outcome"),
      row(5, "include", "include"), row(6, "exclude"), row(7, "include", "not_retrieved"),
    ];
    // r5 to r7 came from citation searching; r3 is a second report of the study r2 belongs to.
    const c = prismaCounts(searches, screening, { duplicates: 208, automation: 0, other: 3 }, 7, { otherIds: new Set(["r5", "r6", "r7"]), otherSetSize: 3, links: { r3: "r2" } });
    expect([c.screened, c.soughtForRetrieval, c.assessed, c.includedFromDatabases]).toEqual([4, 3, 3, 2]);
    expect(c.other).toEqual({ sources: [{ source: "Citation searching", n: 3 }], total: 3, sought: 3, notRetrieved: 1, assessed: 2, excludedWithReasons: [{ reason: OTHER_TA_REASON, n: 1 }], included: 1 });
    expect([c.included, c.reportsIncluded]).toEqual([2, 3]);
    expect(c.warnings).toEqual([]);
    const svg = prismaSvg(c);
    for (const t of ["Identification of studies via other methods", "Citation searching (n = 3)", "Studies included in review (n = 2)", "Reports of included studies (n = 3)", "Not eligible on title or abstract (n = 1)"]) expect(svg).toContain(t);
  });

  it("follows report links to the study's main report", () => {
    expect(mainReportOf("c", { c: "b", b: "a" })).toBe("a");
    expect(mainReportOf("a", { a: "b", b: "a" })).toBe("b");
    expect(mainReportOf("x", {})).toBe("x");
  });

  it("does not adjust numbers that do not add up; it says what to check", () => {
    const c = prismaCounts(searches, [row(1, "maybe"), row(2, "include")], { duplicates: 0, automation: 0, other: 0 }, 4);
    expect(c.screened).toBe(1);
    expect(c.warnings.join(" ")).toMatch(/2 records have not been screened/);
    expect(c.warnings.join(" ")).toMatch(/1 record is marked Maybe/);
    expect(c.warnings.join(" ")).toMatch(/still needs a full-text decision/);
    expect(c.warnings.join(" ")).toMatch(/minus records removed before screening/);
    expect(prismaCounts([], [], { duplicates: 0, automation: 0, other: 0 }, 0).warnings).toEqual(["No searches are logged yet, so the identification numbers are empty."]);
  });

  it("draws the diagram with every box and escapes source names", () => {
    const c = prismaCounts([{ source: "AJOL <African Journals>", kind: "database", recordsIdentified: 9, resultsCount: 9 }], [row(1, "include", "include")], { duplicates: 8, automation: 0, other: 0 }, 1);
    const svg = prismaSvg(c);
    expect(svg.startsWith("<svg")).toBe(true);
    for (const t of ["Records identified from:", "AJOL &lt;African Journals&gt; (n = 9)", "Duplicate records removed (n = 8)", "Records screened (n = 1)", "Reports sought for retrieval (n = 1)", "Reports assessed for eligibility (n = 1)", "Studies included in review (n = 1)", "Identification", "Included"]) expect(svg).toContain(t);
    expect(svg).not.toContain("<African");
  });

  it("writes the search strategy for an appendix", () => {
    const t = searchStrategyText([
      { source: "PubMed", searchedOn: "2026-12-08", query: "cataract[MeSH] AND Uganda", filters: "Years 2000 to 2026", resultsCount: 1234, note: "" },
      { source: "AJOL", searchedOn: "2026-12-09", query: "cataract", filters: "", resultsCount: null, note: "Hand search" },
    ]);
    expect(t).toBe("Search 1: PubMed, searched on 2026-12-08\nQuery: cataract[MeSH] AND Uganda\nLimits: Years 2000 to 2026\nRecords found: 1,234\n\nSearch 2: AJOL, searched on 2026-12-09\nQuery: cataract\nNote: Hand search");
  });
});
