import { describe, expect, it } from "vitest";
import { EMPTY, chaseForm, RANKED_NOTE, apiQuery, chosenDbs, limitsText, typedText, inProject, logEntries, sameWork, searchFromUrl, searchToUrl, typeLabels, type Snapshot } from "../explorer-state";
import { defaultDbs, type Work } from "../types";

const W = (over: Partial<Work> = {}): Work => ({ id: "pubmed:1", source: "pubmed", type: "article-journal", title: "Prevalence of glaucoma in Uganda", authors: [{ family: "Okello", given: "A" }], year: 2020, ...over });

describe("search in the address bar", () => {
  it("round-trips a search, its filters, the page, a citation chase and the project", () => {
    const snap: Snapshot = { source: "openalex", form: { ...EMPTY, keywords: "glaucoma Uganda", yearFrom: "2015", openAccess: true, excludeRetracted: true, country: "ug", sort: "newest" }, chase: { mode: "citing", id: "W123", title: "A paper" } };
    const u = searchFromUrl(searchToUrl(snap, 3, "s-1"));
    expect(u).toMatchObject({ page: 3, study: "s-1", hasSearch: true });
    expect(u.snap).toEqual(snap);
  });
  it("keeps a PubMed advanced query and leaves out empty fields", () => {
    const snap: Snapshot = { source: "pubmed", form: { ...EMPTY, advanced: true, query: 'cataract[MeSH] AND "Uganda"' }, chase: null };
    const url = searchToUrl(snap, 1, "");
    expect(url).toBe("source=pubmed&query=cataract%5BMeSH%5D+AND+%22Uganda%22&advanced=1");
    expect(searchFromUrl(url).snap).toEqual(snap);
  });
  it("treats anything odd in the address as nothing", () => {
    const u = searchFromUrl("source=bing&yearFrom=20x15&sort=random&page=-4&citing=DROP&advanced=1");
    expect(u.snap.source).toBe("all");
    expect(u.snap.form).toMatchObject({ yearFrom: "2015", sort: "relevance", advanced: false });
    expect(u.snap.chase).toBeNull();
    expect(u).toMatchObject({ page: 1, hasSearch: false });
    expect(searchFromUrl(`keywords=${"a".repeat(1500)}`).snap.form.keywords).toHaveLength(1000);
    expect(searchFromUrl("source=pubmed&citing=W1").snap.chase).toBeNull();
  });
});

describe("one paper across sources", () => {
  it("matches by DOI, PubMed ID or OpenAlex ID, and by title within a year when there is nothing else", () => {
    expect(sameWork(W({ doi: "10.1000/A" }), W({ id: "openalex:W1", source: "openalex", doi: "https://doi.org/10.1000/a", title: "Different" }))).toBe(true);
    expect(sameWork(W({ pmid: "5" }), W({ id: "openalex:W1", pmid: "5", title: "x" }))).toBe(true);
    expect(sameWork(W(), W({ id: "crossref:x", source: "crossref", title: "The prevalence of glaucoma in Uganda.", year: 2021 }))).toBe(true);
    expect(sameWork(W(), W({ id: "crossref:x", year: 2023 }))).toBe(false);
    // Two different DOIs are two papers, even with the same title (a paper and its correction).
    expect(sameWork(W({ doi: "10.1000/a" }), W({ id: "x", doi: "10.1000/b" }))).toBe(false);
  });
  it("finds results already in the project", () => {
    const have = [{ doi: "10.1000/a", pmid: null, t: "prevalence of glaucoma in uganda", y: 2019 }];
    expect(inProject(W({ doi: "10.1000/A" }), have)).toBe(true);
    expect(inProject(W(), have)).toBe(true);
    expect(inProject(W({ title: "Something else" }), have)).toBe(false);
  });
});

describe("combined search in the address bar", () => {
  it("keeps the ticked databases, in a fixed order, and drops unknown ones", () => {
    const snap: Snapshot = { source: "all", form: { ...EMPTY, keywords: "x", dbs: "pubmed,crossref" }, chase: null };
    expect(searchFromUrl(searchToUrl(snap, 1, "")).snap).toEqual(snap);
    expect(searchFromUrl("source=all&keywords=x&dbs=bing,europepmc,europepmc").snap.form.dbs).toBe("europepmc");
    expect(chosenDbs("")).toEqual(["pubmed", "europepmc", "openalex", "semanticscholar"]);
  });
  it("leaves Semantic Scholar out of the default set when no key is configured, unless it is ticked", () => {
    expect(chosenDbs("", defaultDbs(false))).toEqual(["pubmed", "europepmc", "openalex"]);
    expect(chosenDbs("", defaultDbs(true))).toEqual(["pubmed", "europepmc", "openalex", "semanticscholar"]);
    expect(chosenDbs("semanticscholar", defaultDbs(false))).toEqual(["semanticscholar"]);
  });
});

describe("type labels on a result", () => {
  it("shows each type once, whatever its case", () => {
    expect(typeLabels({ sourceType: "Journal Article", publicationTypes: ["Journal Article", "Multicenter Study", "randomized controlled trial", "Randomized Controlled Trial"] })).toEqual(["Journal Article", "Multicenter Study", "randomized controlled trial"]);
    expect(typeLabels({ sourceType: "review" })).toEqual(["review"]);
    expect(typeLabels({})).toEqual([]);
  });
});


describe("search log entries", () => {
  it("logs one search per database that answered, without a count for relevance-ranked databases", () => {
    const r = { source: "all" as const, total: 240, perSource: [
      { source: "pubmed" as const, total: 240, sentQuery: "(onchocerciasis epilepsy)", notes: [] },
      { source: "europepmc" as const, total: 0, error: "busy", notes: [] },
      { source: "semanticscholar" as const, total: 268432, sentQuery: "onchocerciasis epilepsy", notes: [] },
    ] };
    expect(logEntries(r, "onchocerciasis epilepsy", false)).toEqual([
      { source: "pubmed", name: "PubMed", kind: "database", query: "(onchocerciasis epilepsy)", total: 240, identified: 240, note: "" },
      { source: "semanticscholar", name: "Semantic Scholar", kind: "database", query: "onchocerciasis epilepsy", total: null, identified: null, note: RANKED_NOTE },
    ]);
  });
  it("logs a single-database search with its count, or without one for Crossref, and keeps the citation-searching note", () => {
    expect(logEntries({ source: "openalex", total: 308, sentQuery: "filter=x" }, "x", true)).toEqual([{ source: "openalex", name: "OpenAlex", kind: "other", query: "filter=x", total: 308, identified: 308, note: "Citation searching" }]);
    expect(logEntries({ source: "crossref", total: 123488 }, "typed words", false)).toEqual([{ source: "crossref", name: "Crossref", kind: "database", query: "typed words", total: null, identified: null, note: RANKED_NOTE }]);
  });
});

describe("citation searching", () => {
  it("starts from an empty form, keeping only the choice to leave out retracted papers", () => {
    const f = chaseForm({ ...EMPTY, keywords: "onchocerciasis", yearFrom: "2015", journal: "Lancet", openAccess: true, excludeRetracted: true });
    expect(f).toEqual({ ...EMPTY, excludeRetracted: true });
    expect(apiQuery({ source: "openalex", form: f, chase: { mode: "referencedBy", id: "W9", title: "T" } }, 1, 25, []).get("keywords")).toBeNull();
  });
});

describe("search log entries for a search sent to Screening", () => {
  it("records the records taken from each database as identified, and says where they went", () => {
    const r = { source: "all" as const, total: 0, perSource: [
      { source: "pubmed" as const, total: 240, sentQuery: "(a b)", notes: [] },
      { source: "semanticscholar" as const, total: 268432, sentQuery: "a b", notes: [] },
    ] };
    const e = logEntries(r, "a b", false, { counts: { pubmed: 238, semanticscholar: 100 }, collection: "All databases: a b (2026-12-15)" });
    expect(e.map((x) => [x.total, x.identified])).toEqual([[240, 238], [null, 100]]);
    expect(e[0].note).toBe('238 of the 240 records it reported could be fetched; that number is recorded as records identified. Sent to Screening as the collection "All databases: a b (2026-12-15)".');
    expect(e[1].note).toContain("The top 100 by relevance were sent");
    expect(logEntries({ source: "pubmed", total: 12, sentQuery: "q" }, "q", false, { counts: { pubmed: 12 }, collection: "C" })[0].note).toBe('Sent to Screening as the collection "C".');
  });
});

describe("the search route's query", () => {
  const snap: Snapshot = { source: "openalex", form: { ...EMPTY, keywords: "malaria", yearFrom: "2010", articleType: "review", country: "ug", openAccess: true }, chase: { mode: "citing", id: "W1", title: "T" } };
  it("carries every field and filter of a single-database search", () => {
    const q = apiQuery(snap, 3, 25, []);
    expect(Object.fromEntries(q)).toEqual({ source: "openalex", page: "3", pageSize: "25", sort: "relevance", keywords: "malaria", yearFrom: "2010", openAccess: "1", articleType: "review", countries: "ug", citing: "W1" });
  });
  it("asks one database of a combined search with only the fields a combined search passes it", () => {
    const all: Snapshot = { source: "all", form: { ...EMPTY, keywords: "malaria", articleType: "review", openAccess: true, dbs: "pubmed,crossref" }, chase: null };
    expect(Object.fromEntries(apiQuery(all, 1, 10, []))).toMatchObject({ source: "all", dbs: "pubmed,crossref" });
    expect(Object.fromEntries(apiQuery(all, 2, 25, [], "crossref"))).toEqual({ source: "crossref", page: "2", pageSize: "25", sort: "relevance", keywords: "malaria", openAccess: "1" });
  });
  it("describes the limits and the words searched for the log", () => {
    expect(limitsText(snap)).toBe("Years 2010 to any; Open access only; Type: Review article; Author country: Uganda; Papers citing: T");
    expect(typedText({ source: "pubmed", form: { ...EMPTY, advanced: true, query: " x[tiab] " }, chase: null })).toBe("x[tiab]");
    expect(typedText({ source: "pubmed", form: { ...EMPTY, keywords: "a", author: "B" }, chase: null })).toBe("a; B");
  });
});
