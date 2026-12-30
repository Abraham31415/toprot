import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EMPTY, apiQuery, externalSearches, logEntries, searchFromUrl, searchToUrl, type Snapshot } from "../explorer-state";
import { buildSemanticUrl } from "../openalex";
import { isPlainQuestion, questionTerms } from "../plain-question";
import { rankWorks, rankingText } from "../rank-results";
import { searchAll, searchLiterature, type Env } from "../search";
import { collectSearch, planSend } from "../send-search";
import type { LitSource, SearchResult, Work } from "../types";

const fx = (n: string) => JSON.parse(readFileSync(path.join(__dirname, "fixtures", n), "utf8"));
const Q = "How common is diabetic retinopathy among adults with type 2 diabetes in Uganda?";
const TERMS = "diabetic retinopathy type 2 diabetes Uganda";
const W = (id: string, title: string, abstract = ""): Work => ({ id, source: "pubmed", type: "article-journal", title, abstract, authors: [], year: 2020 });
const web = (asked: string[], semantic = 200): Env => ({ fetch: (async (u: string) => {
  asked.push(u);
  if (u.includes("search.semantic")) return semantic === 200 ? new Response(JSON.stringify({ ...fx("openalex-search.json"), meta: { count: 50 } })) : new Response("", { status: semantic });
  if (u.includes("openalex")) return new Response(JSON.stringify(fx("openalex-search.json")));
  return new Response(JSON.stringify(fx("europepmc-search.json")));
}) as unknown as typeof fetch });
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("a plain question in the search box", () => {
  it("is recognised, and keywords and Boolean searches are left alone", () => {
    expect(questionTerms(Q)).toBe(TERMS);
    expect(isPlainQuestion("what are the causes of childhood blindness")).toBe(true);
    for (const k of ["glaucoma Uganda", "is glaucoma common", '"what works" AND glaucoma?', "How (glaucoma OR cataract) is common?", "", undefined]) expect(questionTerms(k), String(k)).toBeNull();
    expect(questionTerms("How common is glaucoma?")).toBeNull();
  });
  it("is searched by its topic words, and by meaning in OpenAlex, which then counts as a ranked list", async () => {
    const asked: string[] = [];
    const r = await searchAll({ keywords: Q, yearFrom: 2015, yearTo: 2020, openAccess: true }, ["europepmc", "openalex"], web(asked));
    expect(r.searchedAs).toBe(TERMS);
    expect(new URL(asked.find((u) => u.includes("europepmc"))!).searchParams.get("query")).toContain(`TITLE_ABS:(${TERMS})`);
    const oa = new URL(asked.find((u) => u.includes("openalex"))!).searchParams;
    expect(oa.get("search.semantic")).toBe(Q);
    expect(oa.get("filter")).toBe("publication_year:>2014,publication_year:<2021,is_oa:true");
    expect(r.perSource?.map((o) => [o.source, !!o.ranked])).toEqual([["europepmc", false], ["openalex", true]]);
    expect(r.total).toBe(42);
    expect(logEntries(r, Q, false).map((e) => e.total)).toEqual([42, null]);
  });
  it("falls back to the topic words when OpenAlex cannot match by meaning, but not on a later page", async () => {
    const asked: string[] = [];
    const r = await searchLiterature({ source: "openalex", keywords: Q }, web(asked, 429));
    expect(r.ranked).toBeUndefined();
    expect(new URL(asked[1]).searchParams.get("filter")).toContain(`title_and_abstract.search:${TERMS}`);
    await expect(searchLiterature({ source: "openalex", keywords: Q, page: 2 }, web([], 429))).rejects.toMatchObject({ status: 429 });
  });
  it("uses the topic words when a field or filter that search by meaning does not accept is set", () => {
    expect(buildSemanticUrl(Q, { source: "openalex", countries: ["ug"] })).toBeNull();
    expect(buildSemanticUrl(Q, { source: "openalex", author: "Okello" })).toBeNull();
    expect(buildSemanticUrl(Q, { source: "openalex", sort: "newest" })).toBeNull();
    expect(externalSearches({ ...EMPTY, keywords: "How common is glaucoma in Uganda?" })[2].url).toContain("glaucoma+AND+Uganda");
  });
  it("sends the whole ranked list to Screening, and refuses to mix it with a counted search", async () => {
    expect(planSend([{ source: "openalex", total: 50, ranked: true }])).toMatchObject({ plan: [{ ranked: true, want: 50 }] });
    const page = (source: LitSource, n: number, ranked: boolean): SearchResult => ({ source, total: 50, page: n, pageSize: 25, notes: [], ranked, works: Array.from({ length: 25 }, (_, i) => W(`${n}-${i}`, `T ${n} ${i}`)) });
    expect(await collectSearch(["openalex"], async (s, n) => page(s, n, n === 1))).toEqual({ error: expect.stringContaining("Nothing was saved or logged") });
  });
});

describe("searching full texts in Europe PMC", () => {
  it("is off unless ticked, is kept in the address, and goes only to Europe PMC", () => {
    const snap: Snapshot = { source: "all", form: { ...EMPTY, keywords: "x", fullText: true }, chase: null };
    expect(searchFromUrl(searchToUrl(snap, 1, "")).snap).toEqual(snap);
    expect(apiQuery(snap, 1, 10, []).get("fullText")).toBe("1");
    expect(apiQuery(snap, 1, 10, [], "europepmc").get("fullText")).toBe("1");
    expect(apiQuery(snap, 1, 10, [], "pubmed").get("fullText")).toBeNull();
    expect(apiQuery({ ...snap, source: "pubmed" }, 1, 10, []).get("fullText")).toBeNull();
  });
});

describe("ordering combined results", () => {
  const works = [W("a", "Emerging viral diseases"), W("b", "Sight in Uganda"), W("c", "Diabetic retinopathy at Mulago", "Prevalence in Uganda")];
  it("puts the closest match first by words alone, and keeps every paper", async () => {
    vi.stubEnv("VOYAGE_API_KEY", "");
    expect((await rankWorks("diabetic retinopathy Uganda", works)).map((w) => w.id)).toEqual(["c", "b", "a"]);
    expect(rankingText('("cataract" OR lens*) AND Uganda NOT trachoma')).toBe("cataract lens Uganda");
  });
  it("tries the embedding service once and orders by words when it is busy", async () => {
    vi.stubEnv("VOYAGE_API_KEY", "k");
    const f = vi.fn(async () => new Response("", { status: 429 }));
    vi.stubGlobal("fetch", f);
    expect((await rankWorks("diabetic retinopathy Uganda", works))[0].id).toBe("c");
    expect(f).toHaveBeenCalledTimes(1);
  });
  it("ranks only a search sorted by relevance, and keeps the databases' order if ranking fails", async () => {
    const rank = vi.fn(async (_s: string, w: Work[]) => [...w].reverse());
    const plain = await searchAll({ keywords: "cystic fibrosis" }, ["europepmc"], web([]));
    const ranked = await searchAll({ keywords: "cystic fibrosis" }, ["europepmc"], { ...web([]), rank });
    expect(ranked.works.map((w) => w.id)).toEqual(plain.works.map((w) => w.id).reverse());
    await searchAll({ keywords: "cystic fibrosis", sort: "newest" }, ["europepmc"], { ...web([]), rank });
    expect(rank).toHaveBeenCalledTimes(1);
    const broken = await searchAll({ keywords: "cystic fibrosis" }, ["europepmc"], { ...web([]), rank: async () => { throw new Error("x"); } });
    expect(broken.works).toEqual(plain.works);
  });
});
