import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import * as openalex from "../openalex";
import * as crossref from "../crossref";
import * as pubmed from "../pubmed";
import { fetchPubmedAbstract, fetchVerifiedWork, findRetracted, mergeWork, searchLiterature, type Env } from "../search";
import { LiteratureError, type SearchParams } from "../types";

const fx = (n: string) => readFileSync(path.join(__dirname, "fixtures", n), "utf8");
const json = (n: string) => JSON.parse(fx(n));
const P = (o: Partial<SearchParams> = {}): SearchParams => ({ source: "openalex", keywords: "vitamin A", ...o });
const q = (url: string) => new URL(url).searchParams;

describe("OpenAlex URL builder", () => {
  it("builds precise filters, a field select and paging", () => {
    const { url } = openalex.buildWorksUrl(P({ title: "child mortality", author: "Black", doi: "https://doi.org/10.1016/S0140-6736(94)90737-4", yearFrom: 2010, yearTo: 2020, openAccess: true, articleType: "review", page: 2, pageSize: 10 }), {});
    const s = q(url);
    const filter = s.get("filter")!;
    expect(filter).toContain("doi:10.1016/s0140-6736(94)90737-4");
    expect(filter).toContain("title_and_abstract.search:vitamin A");
    expect(filter).toContain("title.search:child mortality");
    expect(filter).toContain("raw_author_name.search:Black");
    expect(filter).toContain("from_publication_date:2010-01-01");
    expect(filter).toContain("to_publication_date:2020-12-31");
    expect(filter).toContain("is_oa:true");
    expect(filter).toContain("type:review");
    expect(s.get("per-page")).toBe("10");
    expect(s.get("page")).toBe("2");
    expect(s.get("select")).toContain("abstract_inverted_index");
  });
  it("cannot be broken out of its filter by commas, pipes or colons in user text", () => {
    const { url } = openalex.buildWorksUrl(P({ keywords: "a,b|c:d is_oa:false" }), {});
    const filter = q(url).get("filter")!;
    expect(filter.split(",")).toHaveLength(1);
    expect(filter).toBe("title_and_abstract.search:a b c d is_oa false");
  });
  it("clamps page size, adds the key and source id only when given, and ignores a malformed DOI with a note", () => {
    const { url, notes } = openalex.buildWorksUrl(P({ pageSize: 9999, page: -5, doi: "nonsense" }), { apiKey: "K", sourceId: "S1" });
    expect(q(url).get("per-page")).toBe("25");
    expect(q(url).get("page")).toBe("1");
    expect(q(url).get("api_key")).toBe("K");
    expect(q(url).get("filter")).toContain("primary_location.source.id:S1");
    expect(notes.join(" ")).toMatch(/DOI was not in a recognised form/);
    expect(q(openalex.buildWorksUrl(P(), {}).url).has("api_key")).toBe(false);
  });
  it("never rejects an unsafe article type", () => {
    expect(q(openalex.buildWorksUrl(P({ articleType: "x,is_oa:true" }), {}).url).get("filter")).not.toContain("type:");
  });
});

describe("OpenAlex parsing (real response)", () => {
  const { works, total } = openalex.parseWorks(json("openalex-search.json"));
  it("returns the records with provenance and no invented fields", () => {
    expect(works.length).toBeGreaterThan(0);
    expect(total).toBeGreaterThan(works.length);
    for (const w of works) {
      expect(w.source).toBe("openalex");
      expect(w.id).toMatch(/^openalex:W\d+$/);
      expect(w.title.length).toBeGreaterThan(3);
      expect(w.openalexId).toMatch(/^W\d+$/);
      if (w.doi) expect(w.doi).toMatch(/^10\./);
      if (w.landingUrl) expect(w.landingUrl).toMatch(/^https?:\/\//);
    }
  });
  it("reports open access only with a link when the source says it is open", () => {
    for (const w of works) if (w.openAccess && !w.openAccess.isOa) expect(w.openAccess.url).toBeUndefined();
  });
  it("rebuilds abstracts from the inverted index in word order", () => {
    expect(openalex.reconstructAbstract({ world: [1], Hello: [0], again: [2, 3] })).toBe("Hello world again again");
    expect(openalex.reconstructAbstract(null)).toBeUndefined();
    expect(openalex.reconstructAbstract({})).toBeUndefined();
  });
  it("skips records with no title instead of making one up", () => {
    expect(openalex.parseWork({ id: "https://openalex.org/W1", title: null })).toBeNull();
    expect(openalex.parseWork({ title: "No id" })).toBeNull();
  });
});

describe("Crossref (real response)", () => {
  it("builds queries and filters, and says plainly that open access cannot be filtered", () => {
    const { url, notes } = crossref.buildWorksUrl(P({ source: "crossref", title: "t", author: "a", journal: "j", yearFrom: 2000, yearTo: 2010, openAccess: true }));
    const s = q(url);
    expect(s.get("query.title")).toBe("t");
    expect(s.get("query.author")).toBe("a");
    expect(s.get("query.container-title")).toBe("j");
    expect(s.get("filter")).toBe("from-pub-date:2000,until-pub-date:2010");
    expect(notes.join(" ")).toMatch(/does not record open-access status/);
    expect(s.get("select")).not.toContain("language");
  });
  it("parses real records with DOI and structured authors", () => {
    const { works, total } = crossref.parseWorks(json("crossref-search.json"));
    expect(works.length).toBeGreaterThan(0);
    expect(total).toBeGreaterThan(0);
    for (const w of works) {
      expect(w.doi).toMatch(/^10\./);
      expect(w.landingUrl).toBe(`https://doi.org/${w.doi}`);
      expect(w.id).toBe(`crossref:${w.doi}`);
    }
  });
  it("drops items without a DOI or title", () => {
    expect(crossref.parseWork({ title: ["x"] })).toBeNull();
    expect(crossref.parseWork({ DOI: "10.1000/a" })).toBeNull();
  });
  it("turns JATS abstracts into text", () => {
    const w = crossref.parseWork({ DOI: "10.1000/a", title: ["T"], abstract: "<jats:title>Abstract</jats:title><jats:p>Some <jats:italic>text</jats:italic>.</jats:p>" });
    expect(w!.abstract).toBe("Some text.");
  });
});

describe("PubMed (real responses)", () => {
  it("builds a fielded query with filters and neutralises query syntax in user text", () => {
    const { term } = pubmed.buildTerm(P({ source: "pubmed", keywords: 'a" OR [x]', title: "t", author: "Black JA", journal: "Lancet", yearFrom: 2010, yearTo: 2020, openAccess: true, studyType: "Randomized Controlled Trial" }));
    expect(term).toBe('(a OR x) AND (t)[Title] AND (Black JA)[Author] AND (Lancet)[Journal] AND 2010:2020[dp] AND free full text[sb] AND "Randomized Controlled Trial"[pt]');
    expect(pubmed.buildTerm(P({ source: "pubmed", studyType: "Not A Real Type" })).term).toBe("(vitamin A)");
  });
  it("keeps phrases, grouping and truncation in simple keywords so the Boolean order is not changed", () => {
    const { term } = pubmed.buildTerm(P({ source: "pubmed", keywords: 'uganda AND (cataract OR "angle closure glaucoma") NOT child*' }));
    expect(term).toBe('(uganda AND (cataract OR "angle closure glaucoma") NOT child*)');
    const notes: string[] = [];
    expect(pubmed.simpleKeywords("(cataract OR lens", notes)).toBe("cataract OR lens");
    expect(notes[0]).toMatch(/did not match/);
    const n2: string[] = [];
    expect(pubmed.simpleKeywords("cataract[MeSH]", n2)).toBe("cataract");
    expect(n2[0]).toMatch(/advanced query/);
    expect(pubmed.simpleKeywords("cataract[MeSH Terms] AND uganda", [])).toBe("cataract AND uganda");
    expect(pubmed.simpleKeywords("a ( ) b", [])).toBe("a b");
  });
  it("sends an advanced query as typed, and brackets it only when filters are added", () => {
    const query = '("Cataract"[MeSH] OR cataract*[tiab]) AND Uganda[tiab]';
    expect(pubmed.buildTerm(P({ source: "pubmed", keywords: "ignored", title: "ignored", query })).term).toBe(query);
    expect(pubmed.buildTerm(P({ source: "pubmed", query: "a OR b", yearFrom: 2015, studyType: "Systematic Review" })).term).toBe('(a OR b) AND 2015:3000[dp] AND "Systematic Review"[pt]');
    expect(pubmed.buildTerm(P({ source: "pubmed", keywords: "", query: "x".repeat(5000) })).term).toHaveLength(pubmed.MAX_ADVANCED_QUERY);
  });
  it("reports PubMed's query translation, warnings and a link to rerun the search", async () => {
    const esearch = { esearchresult: { count: "0", idlist: [], querytranslation: '"cataract"[MeSH Terms]', errorlist: { phrasesnotfound: ["zzqx"], fieldsnotfound: [] }, warninglist: { phrasesignored: ["the"], quotedphrasesnotfound: [], outputmessages: [] } } };
    const env: Env = { fetch: (async () => new Response(JSON.stringify(esearch))) as unknown as typeof fetch };
    const r = await searchLiterature(P({ source: "pubmed", keywords: "", query: "cataract[MeSH] zzqx" }), env);
    expect(r.queryTranslation).toBe('"cataract"[MeSH Terms]');
    expect(r.sentQuery).toBe("cataract[MeSH] zzqx");
    expect(new URL(r.webUrl!).searchParams.get("term")).toBe("cataract[MeSH] zzqx");
    expect(r.notes.join(" ")).toMatch(/nothing for: zzqx/);
    expect(r.notes.join(" ")).toMatch(/common words: the/);
  });
  it("does not treat an advanced query as a search term for other sources", async () => {
    await expect(searchLiterature(P({ source: "openalex", keywords: "", query: "anything" }), stub(200, {}))).rejects.toThrow(/Enter a keyword/);
  });
  it("parses esummary into works with PMID, DOI and honest open-access flags", () => {
    const ids = json("pubmed-esearch.json").esearchresult.idlist as string[];
    const works = pubmed.parseEsummary(json("pubmed-esummary.json"), ids);
    expect(works.length).toBeGreaterThan(0);
    for (const w of works) {
      expect(w.source).toBe("pubmed");
      expect(w.pmid).toMatch(/^\d+$/);
      expect(w.landingUrl).toBe(`https://pubmed.ncbi.nlm.nih.gov/${w.pmid}/`);
      expect(w.year).toBeGreaterThan(1900);
      if (w.openAccess) expect(w.openAccess.url).toMatch(/\/pmc\/articles\/PMC/);
    }
    expect(works.some((w) => w.publicationTypes?.length)).toBe(true);
  });
  it("extracts the abstract from efetch XML, and returns undefined when there is none", () => {
    const a = pubmed.parseEfetchAbstract(fx("pubmed-efetch.xml"));
    expect(typeof a === "string" || a === undefined).toBe(true);
    expect(pubmed.parseEfetchAbstract("<PubmedArticle></PubmedArticle>")).toBeUndefined();
    expect(pubmed.parseEfetchAbstract('<AbstractText Label="METHODS">We <i>did</i> it.</AbstractText><AbstractText Label="RESULTS">It worked.</AbstractText>')).toBe("Methods: We did it.\nResults: It worked.");
  });
});

const stub = (status: number, body: unknown = {}, headers: Record<string, string> = {}): Env => ({
  fetch: (async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers })) as typeof fetch,
});

describe("citation chasing, country and retraction filters", () => {
  it("adds OpenAlex filters for citing and cited works, author countries and retractions", () => {
    const f = (o: Partial<SearchParams>) => q(openalex.buildWorksUrl(P({ keywords: "", ...o })).url).get("filter") ?? "";
    expect(f({ citing: "W2741809807" })).toBe("cites:W2741809807");
    expect(f({ referencedBy: "W2741809807" })).toBe("cited_by:W2741809807");
    expect(f({ citing: "W1; drop" })).toBe("");
    expect(f({ countries: ["ug", "ke", "ug", "XX"] })).toBe("institutions.country_code:ug|ke");
    expect(f({ countries: ["africa", "ug"] })).toBe("authorships.institutions.continent:africa");
    expect(f({ excludeRetracted: true })).toBe("is_retracted:false");
  });
  it("accepts a chase as the whole query, for OpenAlex only", async () => {
    let url = "";
    const env: Env = { fetch: (async (u: string) => { url = u; return new Response(JSON.stringify({ meta: { count: 0 }, results: [] })); }) as unknown as typeof fetch };
    await searchLiterature(P({ keywords: "", citing: "W2741809807" }), env);
    expect(q(url).get("filter")).toBe("cites:W2741809807");
    await expect(searchLiterature(P({ source: "pubmed", keywords: "", citing: "W2741809807" }), env)).rejects.toThrow(/Enter a keyword/);
  });
  it("marks retracted works from OpenAlex and PubMed", () => {
    expect(openalex.parseWork({ id: "https://openalex.org/W1", title: "T", is_retracted: true, referenced_works_count: 12 })).toMatchObject({ isRetracted: true, referencesCount: 12 });
    expect(openalex.parseWork({ id: "https://openalex.org/W1", title: "T", is_retracted: false })?.isRetracted).toBeUndefined();
    expect(pubmed.parseDoc({ uid: "1", title: "T", pubtype: ["Journal Article", "Retracted Publication"] })?.isRetracted).toBe(true);
  });
  it("reads several abstracts from one efetch response by PMID", () => {
    const xml = `<PubmedArticleSet><PubmedArticle><MedlineCitation Status="x"><PMID Version="1">11</PMID><Abstract><AbstractText>One.</AbstractText></Abstract><CommentsCorrections><PMID>99</PMID></CommentsCorrections></MedlineCitation></PubmedArticle><PubmedArticle><MedlineCitation><PMID Version="1">22</PMID></MedlineCitation></PubmedArticle></PubmedArticleSet>`;
    expect(pubmed.parseEfetchAbstracts(xml)).toEqual({ "11": "One." });
  });
});

describe("retraction check for saved references", () => {
  it("asks OpenAlex for retracted DOIs in batches and PubMed for retracted PMIDs", async () => {
    const urls: string[] = [];
    const env: Env = { fetch: (async (u: string) => {
      urls.push(u);
      if (u.includes("openalex")) return new Response(JSON.stringify({ results: [{ doi: "https://doi.org/10.1000/RETRACTED" }] }));
      return new Response(JSON.stringify({ result: { uids: ["5", "6"], "5": { uid: "5", title: "A", pubtype: ["Retracted Publication"] }, "6": { uid: "6", title: "B", pubtype: ["Journal Article"] } } }));
    }) as unknown as typeof fetch };
    const dois = Array.from({ length: 60 }, (_, i) => `10.1000/x${i}`).concat("10.1000/retracted", "not a doi");
    const r = await findRetracted({ dois, pmids: ["5", "6", "abc"] }, env);
    expect([...r.dois]).toEqual(["10.1000/retracted"]);
    expect([...r.pmids]).toEqual(["5"]);
    expect(urls.filter((u) => u.includes("openalex"))).toHaveLength(2);
    expect(q(urls[0]).get("filter")).toMatch(/^doi:10\.1000\/x0\|.*,is_retracted:true$/);
    expect(r.checked).toBe(63);
  });
});

describe("search orchestration and error handling", () => {
  it("rejects an empty search and a reversed year range before calling any source", async () => {
    await expect(searchLiterature({ source: "openalex" }, stub(200))).rejects.toThrow(/Enter a keyword/);
    await expect(searchLiterature(P({ yearFrom: 2020, yearTo: 2010 }), stub(200))).rejects.toThrow(/first year/);
  });
  it("turns rate limits into a clear message with a retry time", async () => {
    const err = await searchLiterature(P(), stub(429, {}, { "retry-after": "42" })).catch((e) => e);
    expect(err).toBeInstanceOf(LiteratureError);
    expect(err.status).toBe(429);
    expect(err.retryAfter).toBe(42);
    expect(err.message).toMatch(/OpenAlex is limiting requests/);
  });
  it("maps server errors, timeouts and unreadable responses to friendly errors naming the source", async () => {
    await expect(searchLiterature(P({ source: "crossref" }), stub(503))).rejects.toThrow(/Crossref returned an error \(503\)/);
    await expect(searchLiterature(P({ source: "pubmed" }), stub(200, "not json"))).rejects.toThrow(/could not be read/);
    const slow: Env = { fetch: ((_: unknown, init: RequestInit) => new Promise((_res, rej) => init.signal!.addEventListener("abort", () => rej(Object.assign(new Error("a"), { name: "AbortError" }))))) as typeof fetch, timeoutMs: 20 };
    await expect(searchLiterature(P(), slow)).rejects.toThrow(/did not respond in time/);
    const down: Env = { fetch: (async () => { throw new Error("ECONNRESET"); }) as typeof fetch };
    await expect(searchLiterature(P(), down)).rejects.toThrow(/Could not reach OpenAlex/);
  });
  it("runs a complete OpenAlex search from a real response", async () => {
    const r = await searchLiterature(P(), stub(200, json("openalex-search.json")));
    expect(r.source).toBe("openalex");
    expect(r.works.length).toBeGreaterThan(0);
    expect(r.page).toBe(1);
  });
  it("resolves a journal name to a source id, tells the user which journal matched, and handles no match", async () => {
    const calls: string[] = [];
    const env: Env = { fetch: (async (u: string) => { calls.push(u); return new Response(JSON.stringify(u.includes("/sources") ? { results: [{ id: "https://openalex.org/S49861241", display_name: "The Lancet" }] } : json("openalex-search.json"))); }) as unknown as typeof fetch };
    const r = await searchLiterature(P({ journal: "Lancet" }), env);
    expect(calls[1]).toContain("primary_location.source.id%3AS49861241");
    expect(r.notes.join(" ")).toMatch(/matched "The Lancet"/);
    const none = await searchLiterature(P({ journal: "zzzz" }), stub(200, { results: [] }));
    expect(none.works).toEqual([]);
    expect(none.notes[0]).toMatch(/no journal matching/);
  });
  it("runs PubMed as search then summary, and returns empty results without a second call", async () => {
    let calls = 0;
    const env: Env = { fetch: (async (u: string) => { calls++; return new Response(u.includes("efetch") ? fx("pubmed-efetch.xml") : JSON.stringify(u.includes("esearch") ? json("pubmed-esearch.json") : json("pubmed-esummary.json"))); }) as unknown as typeof fetch };
    const r = await searchLiterature(P({ source: "pubmed" }), env);
    expect(calls).toBe(3); // search, summaries, and every abstract on the page in one request
    expect(r.works.length).toBeGreaterThan(0);
    expect(r.works.find((w) => w.pmid === "38169175")?.abstract).toMatch(/^Background: Nutritional status/);
    // If the abstracts request fails, the results still come back.
    const flaky: Env = { fetch: (async (u: string) => (u.includes("efetch") ? new Response("", { status: 500 }) : new Response(JSON.stringify(u.includes("esearch") ? json("pubmed-esearch.json") : json("pubmed-esummary.json"))))) as unknown as typeof fetch };
    expect((await searchLiterature(P({ source: "pubmed" }), flaky)).works.length).toBe(r.works.length);
    let c2 = 0;
    const empty: Env = { fetch: (async () => { c2++; return new Response(JSON.stringify({ esearchresult: { count: "0", idlist: [] } })); }) as unknown as typeof fetch };
    expect((await searchLiterature(P({ source: "pubmed" }), empty)).works).toEqual([]);
    expect(c2).toBe(1);
  });
  it("surfaces a PubMed query error", async () => {
    await expect(searchLiterature(P({ source: "pubmed" }), stub(200, { esearchresult: { ERROR: "bad term" } }))).rejects.toThrow(/bad term/);
  });
  it("validates PubMed IDs before fetching an abstract", async () => {
    await expect(fetchPubmedAbstract("abc", stub(200, ""))).rejects.toThrow(/not a valid PubMed ID/);
    expect(await fetchPubmedAbstract("123", stub(200, '<AbstractText>Hi.</AbstractText>'))).toBe("Hi.");
  });
});

describe("verified re-fetch for saving", () => {
  it("uses Crossref for a DOI and returns its record", async () => {
    const item = json("crossref-search.json").message.items[0];
    const env: Env = { fetch: (async () => new Response(JSON.stringify({ message: item }))) as unknown as typeof fetch };
    const w = await fetchVerifiedWork({ doi: item.DOI }, env);
    expect(w?.source).toBe("crossref");
    expect(w?.doi).toBe(item.DOI.toLowerCase());
  });
  it("falls back to OpenAlex when Crossref does not know the DOI", async () => {
    const oa = json("openalex-search.json").results[0];
    const env: Env = { fetch: (async (u: string) => (u.includes("crossref") ? new Response("", { status: 404 }) : new Response(JSON.stringify(oa)))) as unknown as typeof fetch };
    const w = await fetchVerifiedWork({ doi: "10.1000/unknown" }, env);
    expect(w?.source).toBe("openalex");
  });
  it("returns null when no source has the record, and rejects malformed identifiers without calling out", async () => {
    expect(await fetchVerifiedWork({ doi: "10.1000/none" }, stub(404))).toBeNull();
    let calls = 0;
    const env: Env = { fetch: (async () => { calls++; return new Response("{}"); }) as unknown as typeof fetch };
    expect(await fetchVerifiedWork({ doi: "junk", pmid: "abc", openalexId: "X1" }, env)).toBeNull();
    expect(calls).toBe(0);
  });
  it("propagates a rate limit instead of pretending the record does not exist", async () => {
    await expect(fetchVerifiedWork({ doi: "10.1000/a" }, stub(429))).rejects.toThrow(/limiting requests/);
  });
});

describe("saving keeps what every source knows about the paper", () => {
  const OA = (doi: string, over: Record<string, unknown> = {}) => ({ ...json("openalex-search.json").results[0], id: "https://openalex.org/W9", doi: `https://doi.org/${doi}`, ids: { pmid: null }, open_access: { is_oa: true, oa_status: "gold", oa_url: "https://example.org/free.pdf" }, ...over });
  const EF = (pmid: string) => `<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID Version="1">${pmid}</PMID><Article><Abstract><AbstractText>Hi.</AbstractText></Abstract><PublicationTypeList><PublicationType UI="x">Journal Article</PublicationType><PublicationType UI="y">Randomized Controlled Trial</PublicationType></PublicationTypeList></Article></MedlineCitation><PubmedData><ArticleIdList><ArticleId IdType="pubmed">${pmid}</ArticleId><ArticleId IdType="pmc">PMC9</ArticleId></ArticleIdList><ReferenceList><Reference><ArticleIdList><ArticleId IdType="pmc">PMC1</ArticleId></ArticleIdList></Reference></ReferenceList></PubmedData></PubmedArticle></PubmedArticleSet>`;

  it("asks PubMed first for a PubMed result with a DOI, so the PMID, abstract and study type are kept", async () => {
    const asked: string[] = [];
    const env: Env = { fetch: (async (u: string) => {
      asked.push(new URL(u).hostname + new URL(u).pathname);
      if (u.includes("esummary")) return new Response(JSON.stringify(json("pubmed-esummary.json")));
      if (u.includes("efetch")) return new Response(fx("pubmed-efetch.xml"));
      if (u.includes("openalex")) return new Response(JSON.stringify(OA("10.1016/j.clnu.2023.12.017")));
      return new Response("", { status: 500 });
    }) as unknown as typeof fetch };
    const w = await fetchVerifiedWork({ doi: "10.1016/j.clnu.2023.12.017", pmid: "38169175", source: "pubmed" }, env);
    expect(w).toMatchObject({ source: "pubmed", pmid: "38169175", doi: "10.1016/j.clnu.2023.12.017", openalexId: "W9" });
    expect(w?.abstract).toMatch(/^Background: Nutritional status/);
    expect(w?.publicationTypes).toContain("Practice Guideline");
    expect(w?.openAccess).toMatchObject({ isOa: true, url: "https://example.org/free.pdf" });
    expect(asked.some((a) => a.includes("crossref"))).toBe(false);
  });
  it("completes a Crossref record with the PMID from OpenAlex and the abstract, study type and PMC copy from PubMed", async () => {
    const item = { ...json("crossref-search.json").message.items[0], abstract: undefined };
    const env: Env = { fetch: (async (u: string) => {
      if (u.includes("crossref")) return new Response(JSON.stringify({ message: item }));
      if (u.includes("openalex")) return new Response(JSON.stringify(OA(item.DOI.toLowerCase(), { ids: { pmid: "https://pubmed.ncbi.nlm.nih.gov/123" }, abstract_inverted_index: null, open_access: { is_oa: false, oa_status: "closed", oa_url: null } })));
      if (u.includes("efetch")) return new Response(EF("123"));
      return new Response("", { status: 500 });
    }) as unknown as typeof fetch };
    const w = await fetchVerifiedWork({ doi: item.DOI }, env);
    expect(w).toMatchObject({ source: "crossref", pmid: "123", openalexId: "W9", abstract: "Hi." });
    expect(w?.title).toBe(json("crossref-search.json").message.items[0].title[0]);
    expect(w?.publicationTypes).toContain("Randomized Controlled Trial");
    // The paper's own PMC copy, not one from its reference list.
    expect(w?.openAccess).toMatchObject({ isOa: true, url: "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC9/" });
  });
  it("still returns the verified record when completing it fails, and never merges a different paper", async () => {
    const item = json("crossref-search.json").message.items[0];
    const failing: Env = { fetch: (async (u: string) => (u.includes("crossref") ? new Response(JSON.stringify({ message: item })) : new Response("", { status: 500 }))) as unknown as typeof fetch };
    expect((await fetchVerifiedWork({ doi: item.DOI }, failing))?.source).toBe("crossref");
    const other: Env = { fetch: (async (u: string) => (u.includes("crossref") ? new Response(JSON.stringify({ message: item })) : new Response(JSON.stringify(OA("10.9999/other"))))) as unknown as typeof fetch };
    expect((await fetchVerifiedWork({ doi: item.DOI }, other))?.openalexId).toBeUndefined();
    // An efetch answer for another PMID is not used either.
    const wrongPmid: Env = { fetch: (async (u: string) => (u.includes("esummary") ? new Response(JSON.stringify(json("pubmed-esummary.json"))) : u.includes("efetch") ? new Response(EF("999")) : new Response("", { status: 404 }))) as unknown as typeof fetch };
    expect((await fetchVerifiedWork({ pmid: "38169175", source: "pubmed" }, wrongPmid))?.abstract).toBeUndefined();
  });
  it("asks OpenAlex first, by its own id, for an OpenAlex result", async () => {
    const asked: string[] = [];
    const env: Env = { fetch: (async (u: string) => { asked.push(u); return u.includes("openalex") ? new Response(JSON.stringify(OA("10.1000/x"))) : new Response("", { status: 404 }); }) as unknown as typeof fetch };
    const w = await fetchVerifiedWork({ doi: "10.1000/x", openalexId: "W9", source: "openalex" }, env);
    expect(w?.source).toBe("openalex");
    expect(asked[0]).toContain("/works/W9");
  });
  it("merges only into empty fields, takes a free copy from any source and keeps a retraction", () => {
    const base = { id: "pubmed:1", source: "pubmed" as const, type: "article-journal" as const, title: "T", authors: [], journal: "J", abstract: "Own", openAccess: { isOa: false } };
    const m = mergeWork(base, { journal: "Other", abstract: "Theirs", pmid: "1", keywords: [], openAccess: { isOa: true, url: "u" }, isRetracted: true });
    expect(m).toMatchObject({ journal: "J", abstract: "Own", pmid: "1", openAccess: { isOa: true, url: "u" }, isRetracted: true });
    expect(m.keywords).toBeUndefined();
    expect(pubmed.parseEfetchRecord(EF("5"))).toMatchObject({ abstract: "Hi.", pmcUrl: "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC9/" });
  });
});

