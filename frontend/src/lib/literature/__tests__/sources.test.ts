import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { stripMarkup } from "../../refs/model";
import * as crossref from "../crossref";
import * as europepmc from "../europepmc";
import * as openalex from "../openalex";
import * as pubmed from "../pubmed";
import * as s2 from "../semanticscholar";
import { externalSearches, pageCount } from "../explorer-state";
import { EMPTY } from "../explorer-state";
import { S2_BACKOFF_STEPS, fetchVerifiedWork, fetchVerifiedWorks, searchAll, searchLiterature, type Env } from "../search";
import type { SearchParams } from "../types";

// Fixtures follow the response shapes in each service's documentation; they are written for these tests, not recorded.
const fx = (n: string) => JSON.parse(readFileSync(path.join(__dirname, "fixtures", n), "utf8"));
const P = (o: Partial<SearchParams> = {}): SearchParams => ({ source: "europepmc", keywords: "glaucoma uganda", ...o });
const q = (url: string) => new URL(url).searchParams;

describe("Europe PMC", () => {
  it("builds a fielded query with years, open access and sort, keeping the user's Boolean grouping", () => {
    const { query } = europepmc.buildQuery(P({ keywords: 'glaucoma AND (uganda OR kenya)', title: "intraocular: pressure", author: 'Okello "J"', journal: "BMC Ophthalmol", doi: "https://doi.org/10.1000/ABC", yearFrom: 2015, openAccess: true, sort: "cited" }));
    expect(query).toBe('DOI:"10.1000/abc" AND TITLE_ABS:(glaucoma AND (uganda OR kenya)) AND TITLE:(intraocular pressure) AND AUTH:"Okello J" AND JOURNAL:"BMC Ophthalmol" AND FIRST_PDATE:[2015 TO 3000] AND OPEN_ACCESS:y sort_cited:y');
    expect(europepmc.buildQuery(P({ fullText: true })).query).toBe("(glaucoma uganda)");
    expect(europepmc.buildQuery(P({ sort: "newest" })).query).toMatch(/ sort_date:y$/);
  });
  it("cannot be steered by field tags or unbalanced brackets in the keywords", () => {
    const notes: string[] = [];
    expect(europepmc.epmcKeywords('glaucoma) OR SRC:PAT "x', notes)).toBe("glaucoma OR SRC PAT x");
    expect(notes.length).toBe(3);
  });
  it("asks for full records with synonyms and a cursor", () => {
    const s = q(europepmc.buildSearchUrl("x", { pageSize: 10, cursor: "*" }));
    expect(s.get("resultType")).toBe("core");
    expect(s.get("cursorMark")).toBe("*");
    expect(s.get("synonym")).toBe("true");
    expect(q(europepmc.buildSearchUrl("x", { pageSize: 10, cursor: "abc", idsOnly: true })).get("resultType")).toBe("idlist");
  });
  it("parses journal articles and preprints, with the PMC copy as the free version, and drops records without a title", () => {
    const { total, works, next } = europepmc.parseSearch(fx("europepmc-search.json"));
    expect(total).toBe(42);
    expect(next).toBe("AoIIQ0dGYz8oMzg=");
    expect(works).toHaveLength(2);
    const [a, b] = works;
    expect(a).toMatchObject({ id: "europepmc:MED:38169175", pmid: "38169175", doi: "10.1016/j.clnu.2023.12.017", journal: "Clinical nutrition (Edinburgh, Scotland)", year: 2024, month: 2, volume: "43", issue: "2", pages: "413-445", citedBy: 57, epmcId: "MED:38169175" });
    expect(a.title).toBe("ESPEN-ESPGHAN-ECFS guideline on nutrition care for cystic fibrosis");
    expect(a.authors).toEqual([{ family: "Wilschanski", given: "Michael" }, { family: "Munck", given: "Anne" }, { literal: "ESPEN Working Group" }]);
    expect(a.abstract).toBe("Background: Nutritional status is paramount in Cystic Fibrosis.\nMethods: The study was developed by an international working group.");
    expect(a.openAccess).toMatchObject({ isOa: true, url: "https://europepmc.org/article/PMC/PMC1234567" });
    expect(b).toMatchObject({ type: "article", sourceType: "preprint", journal: "medRxiv", year: 2025, epmcId: "PPR:PPR812345", openAccess: { isOa: true, url: "https://doi.org/10.1101/2025.01.02.25300001" } });
    expect(b.pmid).toBeUndefined();
  });
  it("reaches a later page with one id-only request for the records before it, and stops at the paging limit", async () => {
    const asked: string[] = [];
    const env: Env = { fetch: (async (u: string) => { asked.push(u); return new Response(JSON.stringify(q(u).get("resultType") === "idlist" ? { hitCount: 42, nextCursorMark: `c${asked.length}` } : fx("europepmc-search.json"))); }) as unknown as typeof fetch };
    const r = await searchLiterature(P({ page: 3, pageSize: 10 }), env);
    expect(asked.map((u) => [q(u).get("resultType"), q(u).get("pageSize"), q(u).get("cursorMark")])).toEqual([["idlist", "20", "*"], ["core", "10", "c1"]]);
    expect(r).toMatchObject({ source: "europepmc", total: 42, page: 3 });
    asked.length = 0;
    const past = await searchLiterature(P({ page: 6, pageSize: 10 }), env);
    expect(past).toMatchObject({ total: 42, works: [] });
    expect(asked).toHaveLength(1);
    expect(q(europepmc.buildSearchUrl("x", { pageSize: 5000, cursor: "*", idsOnly: true })).get("pageSize")).toBe("1000");
    expect(q(europepmc.buildSearchUrl("x", { pageSize: 500, cursor: "*" })).get("pageSize")).toBe("100");
    expect(r.webUrl).toContain("europepmc.org/search?query=");
    await expect(searchLiterature(P({ page: europepmc.EPMC_MAX_PAGE + 1 }), env)).rejects.toThrow(/paged to page/);
  });
  it("finds a record by its own id, for saving a preprint without a PMID", () => {
    expect(europepmc.idQuery("PPR:PPR812345")).toBe("EXT_ID:PPR812345 AND SRC:PPR");
    expect(europepmc.idQuery("PPR:x y")).toBeNull();
  });
});

describe("Semantic Scholar", () => {
  it("sends plain words, the year range, open access and paging, and explains what it ignored", () => {
    const b = s2.buildSearchUrl(P({ source: "semanticscholar", keywords: '"glaucoma" AND (uganda OR kenya)', author: "Okello", yearFrom: 2015, openAccess: true, page: 2, pageSize: 20, sort: "cited" }))!;
    const s = q(b.url);
    expect(s.get("query")).toBe("glaucoma uganda kenya");
    expect(s.get("offset")).toBe("20");
    expect(s.get("limit")).toBe("20");
    expect(s.get("year")).toBe("2015-");
    expect(s.has("openAccessPdf")).toBe(true);
    expect(b.notes).toHaveLength(3);
    expect(b.notes.join(" ")).toMatch(/plain words.*author or journal.*relevance only/);
    expect(s2.buildSearchUrl(P({ source: "semanticscholar", keywords: "", title: "" }))).toBeNull();
  });
  it("parses papers with their DOI, PMID and free PDF", () => {
    const { total, works } = s2.parseSearch(fx("semanticscholar-search.json"));
    expect(total).toBe(1280);
    expect(works).toHaveLength(2);
    expect(works[0]).toMatchObject({ doi: "10.1186/s12886-020-01234-5", pmid: "32000001", journal: "BMC Ophthalmology", year: 2020, month: 3, volume: "20", pages: "101-109", citedBy: 12, s2Id: "649def34f8be52c8b66281af98ae884c09aef38b", openAccess: { isOa: true, url: "https://example.org/paper.pdf" } });
    expect(works[0].authors[0]).toMatchObject({ family: "Nakato" });
    expect(works[1]).toMatchObject({ landingUrl: "https://www.semanticscholar.org/paper/0000000000000000000000000000000000000001", openAccess: { isOa: false } });
  });
  it("sends the key only to Semantic Scholar, and refuses to page past its first 1,000 results", async () => {
    let header: string | null = null;
    const env: Env = { s2Key: "k", fetch: (async (_u: string, init?: RequestInit) => { header = new Headers(init?.headers).get("x-api-key"); return new Response(JSON.stringify(fx("semanticscholar-search.json"))); }) as unknown as typeof fetch };
    await searchLiterature(P({ source: "semanticscholar" }), env);
    expect(header).toBe("k");
    await expect(searchLiterature(P({ source: "semanticscholar", page: 51, pageSize: 20 }), env)).rejects.toThrow(/first 1,000/);
  });
  it("backs off after a refusal when it has a key (base, then twice base, then gives up), and not without one", async () => {
    let calls = 0;
    const waits: number[] = [];
    const real = globalThis.setTimeout;
    const spy = vi.spyOn(globalThis, "setTimeout").mockImplementation(((fn: () => void, ms?: number) => { if (ms !== 12000) waits.push(ms ?? 0); return real(fn, 0); }) as typeof setTimeout);
    try {
      const refuseOnce = (async () => (++calls === 1 ? new Response("", { status: 429 }) : new Response(JSON.stringify(fx("semanticscholar-search.json"))))) as unknown as typeof fetch;
      const r = await searchLiterature(P({ source: "semanticscholar" }), { s2Key: "k", retryDelayMs: 50, fetch: refuseOnce });
      expect([calls, waits]).toEqual([2, [50]]);
      expect(r.works.length).toBeGreaterThan(0);

      const refuseAll = (async () => { calls++; return new Response("", { status: 429 }); }) as unknown as typeof fetch;
      calls = 0; waits.length = 0;
      await expect(searchLiterature(P({ source: "semanticscholar" }), { s2Key: "k", retryDelayMs: 50, fetch: refuseAll })).rejects.toMatchObject({ status: 429 });
      expect([calls, waits]).toEqual([1 + S2_BACKOFF_STEPS, [50, 100]]);

      calls = 0; waits.length = 0;
      await expect(searchLiterature(P({ source: "semanticscholar" }), { retryDelayMs: 50, fetch: refuseAll })).rejects.toMatchObject({ status: 429 });
      expect([calls, waits]).toEqual([1, []]);

      calls = 0;
      await expect(searchLiterature(P({ source: "europepmc" }), { s2Key: "k", retryDelayMs: 50, fetch: refuseAll })).rejects.toMatchObject({ status: 429 });
      expect(calls).toBe(1);
    } finally {
      spy.mockRestore();
    }
  });
});

describe("searching all databases at once", () => {
  const ROUTES = (failing: string[] = []): Env => ({ fetch: (async (u: string) => {
    for (const f of failing) if (u.includes(f)) return new Response("", { status: 429 });
    if (u.includes("europepmc")) return new Response(JSON.stringify(fx("europepmc-search.json")));
    if (u.includes("semanticscholar")) return new Response(JSON.stringify({ total: 1, data: [{ paperId: "a".repeat(40), externalIds: { DOI: "10.1101/2025.01.02.25300001" }, title: "Prevalence of glaucoma in rural Uganda: a population survey", year: 2025, authors: [{ name: "James Okello" }], citationCount: 3 }] }));
    return new Response("", { status: 404 });
  }) as unknown as typeof fetch });

  it("merges the databases' pages, shows each paper once and records every database that found it", async () => {
    const r = await searchAll({ keywords: "glaucoma uganda" }, ["europepmc", "semanticscholar"], ROUTES());
    expect(r.source).toBe("all");
    expect(r.perSource?.map((o) => [o.source, o.total])).toEqual([["europepmc", 42], ["semanticscholar", 1]]);
    // Semantic Scholar's count is every paper matching any word, so it is not added to the combined total.
    expect(r.total).toBe(42);
    expect(r.works).toHaveLength(2);
    const preprint = r.works.find((w) => w.doi === "10.1101/2025.01.02.25300001")!;
    expect(preprint.foundIn).toEqual(["europepmc", "semanticscholar"]);
    // Completed with what the other database knew.
    expect(preprint).toMatchObject({ s2Id: "a".repeat(40), epmcId: "PPR:PPR812345" });
  });
  it("keeps going when one database is busy, and fails only when none answer", async () => {
    const r = await searchAll({ keywords: "glaucoma uganda" }, ["europepmc", "semanticscholar"], ROUTES(["semanticscholar"]));
    expect(r.works.length).toBe(2);
    expect(r.perSource?.find((o) => o.source === "semanticscholar")?.error).toMatch(/limiting requests/);
    expect(r.perSource?.find((o) => o.source === "semanticscholar")?.errorStatus).toBe(429);
    await expect(searchAll({ keywords: "x" }, ["europepmc", "semanticscholar"], ROUTES(["europepmc", "semanticscholar"]))).rejects.toThrow(/None of the databases/);
    await expect(searchAll({ keywords: "" }, ["europepmc"], ROUTES())).rejects.toThrow(/Enter a keyword/);
    await expect(searchAll({ keywords: "x" }, [], ROUTES())).rejects.toThrow(/at least one database/);
  });
  it("pages as far as the deepest database allows", () => {
    expect(pageCount({ source: "all", total: 0, pageSize: 10, perSource: [{ source: "europepmc", total: 5000 }, { source: "semanticscholar", total: 30 }, { source: "pubmed", total: 900, error: "x" }] })).toBe(25);
    expect(pageCount({ source: "semanticscholar", total: 5000, pageSize: 20 })).toBe(50);
    expect(pageCount({ source: "pubmed", total: 0, pageSize: 20 })).toBe(1);
  });
});

describe("saving from the new databases", () => {
  it("verifies a preprint with no PMID by its Europe PMC id when nothing else knows it", async () => {
    const asked: string[] = [];
    const env: Env = { fetch: (async (u: string) => { asked.push(u); return u.includes("europepmc") ? new Response(JSON.stringify({ hitCount: 1, resultList: { result: [fx("europepmc-search.json").resultList.result[1]] } })) : new Response("", { status: 404 }); }) as unknown as typeof fetch };
    const w = await fetchVerifiedWork({ doi: "10.1101/2025.01.02.25300001", epmcId: "PPR:PPR812345", source: "europepmc" }, env);
    expect(w).toMatchObject({ source: "europepmc", epmcId: "PPR:PPR812345" });
    expect(q(asked[0]).get("query")).toBe("EXT_ID:PPR812345 AND SRC:PPR");
  });
});

describe("regional databases opened on their own websites", () => {
  it("carries the keywords to Global Index Medicus, African Index Medicus and AJOL", () => {
    const [gim, aim, ajol] = externalSearches({ ...EMPTY, keywords: "glaucoma uganda" });
    expect(q(gim.url).get("q")).toBe("glaucoma uganda");
    expect(q(aim.url).get("filter[db][]")).toBe("AIM");
    expect(q(ajol.url).get("query")).toBe("glaucoma AND uganda");
    expect(q(externalSearches({ ...EMPTY, keywords: "glaucoma OR cataract" })[2].url).get("query")).toBe("glaucoma OR cataract");
    expect(externalSearches(EMPTY)).toEqual([]);
  });
});

describe("saving many records at once", () => {
  const OA = (doi: string, id: string, pmid?: string) => ({ ...JSON.parse(readFileSync(path.join(__dirname, "fixtures", "openalex-search.json"), "utf8")).results[0], id: `https://openalex.org/${id}`, doi: `https://doi.org/${doi}`, ids: { pmid: pmid ? `https://pubmed.ncbi.nlm.nih.gov/${pmid}` : null }, open_access: { is_oa: true, oa_status: "gold", oa_url: `https://example.org/${id}.pdf` }, title: `Paper ${id}` });
  const routes = (asked: { url: string; method: string; body?: string }[], over: (u: string) => Response | undefined = () => undefined): Env => ({ fetch: (async (u: string, init?: RequestInit) => {
    asked.push({ url: u, method: init?.method ?? "GET", body: init?.body as string | undefined });
    const o = over(u); if (o) return o;
    if (u.includes("openalex.org/works?")) {
      const f = q(u).get("filter") ?? "";
      const results = [];
      if (f.includes("10.1016/j.clnu.2023.12.017")) results.push(OA("10.1016/j.clnu.2023.12.017", "W1"));
      if (f.includes("W2")) results.push(OA("10.1000/two", "W2", "38169175"));
      return new Response(JSON.stringify({ meta: { count: results.length }, results }));
    }
    if (u.includes("esummary")) return new Response(JSON.stringify(fx("pubmed-esummary.json")));
    if (u.includes("efetch")) return new Response(readFileSync(path.join(__dirname, "fixtures", "pubmed-efetch.xml"), "utf8"));
    if (u.includes("europepmc")) return new Response(JSON.stringify(fx("europepmc-search.json")));
    if (u.includes("paper/batch")) return new Response(JSON.stringify([{ paperId: "b".repeat(40), externalIds: {}, title: "A Semantic Scholar paper", year: 2022, authors: [{ name: "Jane Nakato" }] }, null]));
    if (u.includes("crossref")) return new Response(JSON.stringify({ message: fx("crossref-search.json").message.items[0] }));
    return new Response("", { status: 404 });
  }) as unknown as typeof fetch });

  it("batches the lookups and still takes each record from its own database first, completed from the others", async () => {
    const asked: { url: string; method: string; body?: string }[] = [];
    const out = await fetchVerifiedWorks([
      { pmid: "38169175", doi: "10.1016/j.clnu.2023.12.017", source: "pubmed" },
      { openalexId: "W2", source: "openalex" },
      { epmcId: "PPR:PPR812345", doi: "10.1101/2025.01.02.25300001", source: "europepmc" },
      { s2Id: "b".repeat(40), source: "semanticscholar" },
      { s2Id: "c".repeat(40), source: "semanticscholar" },
    ], routes(asked));
    expect(out.map((o) => o.work?.source)).toEqual(["pubmed", "openalex", "europepmc", "semanticscholar", undefined]);
    // PubMed record completed with OpenAlex's id and free copy; OpenAlex record completed with PubMed's abstract and study types.
    expect(out[0].work).toMatchObject({ openalexId: "W1", openAccess: { url: "https://example.org/W1.pdf" } });
    expect(out[0].work?.abstract).toMatch(/^Background: Nutritional status/);
    expect(out[1].work?.publicationTypes).toContain("Practice Guideline");
    expect(out[2].work?.epmcId).toBe("PPR:PPR812345");
    // The one no batch knew is looked up on its own, and is reported as not found.
    expect(out[4]).toEqual({ work: null });
    expect(asked.find((a) => a.url.includes("paper/batch"))).toMatchObject({ method: "POST" });
    expect(JSON.parse(asked.find((a) => a.url.includes("paper/batch"))!.body!).ids).toHaveLength(2);
    // A handful of requests for five records, not several each.
    expect(asked.length).toBeLessThanOrEqual(9);
  });
  it("looks up Crossref results one by one, and stops at a rate limit, reporting the rest as not reached", async () => {
    const asked: { url: string; method: string }[] = [];
    const item = fx("crossref-search.json").message.items[0];
    const ok = await fetchVerifiedWorks([{ doi: item.DOI, source: "crossref" }], routes(asked));
    expect(ok[0].work?.source).toBe("crossref");
    const limited = await fetchVerifiedWorks([{ doi: "10.1000/a", source: "crossref" }, { doi: "10.1000/b", source: "crossref" }], routes([], (u) => (u.includes("crossref") ? new Response("", { status: 429 }) : undefined)));
    expect(limited.map((o) => o.error?.status)).toEqual([429, 429]);
  });
  it("falls back to one at a time when a batch fails", async () => {
    let summaries = 0;
    const asked: { url: string; method: string }[] = [];
    const out = await fetchVerifiedWorks([{ pmid: "38169175", source: "pubmed" }], routes(asked, (u) => (u.includes("esummary") && summaries++ === 0 ? new Response("", { status: 500 }) : undefined)));
    expect(out[0].work?.pmid).toBe("38169175");
    expect(summaries).toBe(2);
  });
});

describe("character codes in a database's text", () => {
  const record = (body: string) => `<PubmedArticle><MedlineCitation><PMID Version="1">7</PMID><Article><Abstract>${body}</Abstract></Article></MedlineCitation></PubmedArticle>`;
  it("shows PubMed's letters, dashes and spaces as people write them, in the headings too", () => {
    const xml = record('<AbstractText Label="BACKGROUND &amp; AIMS">Guillain-Barr&#xe9; syndrome (GBS) was described by Gu&#233;rin.</AbstractText><AbstractText Label="INTRODUCCI&#xd3;N">n&#x2009;=&#xa0;757&#x2009;601; 95% CI 1.2&#x2013;3.4, <i>p</i>&#x2009;&lt;&#x2009;0.05.</AbstractText>');
    const expected = "Background & aims: Guillain-Barré syndrome (GBS) was described by Guérin.\nIntroducción: n = 757 601; 95% CI 1.2–3.4, p < 0.05.";
    expect(pubmed.parseEfetchAbstract(xml)).toBe(expected);
    expect(pubmed.parseEfetchAbstracts(xml)).toEqual({ 7: expected });
    expect(pubmed.parseEfetchRecord(xml).abstract).toBe(expected);
  });
  it("reads a code once, and leaves alone what is not a code for a character", () => {
    expect(stripMarkup("&amp;#xe9; and &amp;lt;")).toBe("&#xe9; and &lt;");
    expect(stripMarkup("&#X3B1;-synuclein &#x1D6FC; it&apos;s&nbsp;5")).toBe("α-synuclein 𝛼 it's 5");
    for (const s of ["AT&T; Q&A", "&#0;", "&#x7;", "&#xd800;", "&#x110000;", "&#9999999;", "&#xzz;", "&unknown;", "&constructor;"]) expect(stripMarkup(s)).toBe(s);
  });
  it("decodes names, titles, journals and abstracts from the other databases", () => {
    const cr = crossref.parseWork({ DOI: "10.1000/x", title: ["Gu&#xe9;rin &amp; others"], "container-title": ["Ophthalmology &amp; Strabismus"], publisher: "Wiley &amp; Sons", author: [{ family: "Gu&#233;rin", given: "Ren&#xe9;" }, { name: "Children&#x2019;s Health" }], abstract: "<jats:p>Low&#x2009;vision&#x0D; in children</jats:p>" })!;
    expect(cr).toMatchObject({ title: "Guérin & others", journal: "Ophthalmology & Strabismus", publisher: "Wiley & Sons", abstract: "Low vision in children", authors: [{ family: "Guérin", given: "René" }, { literal: "Children’s Health" }] });
    const oa = openalex.parseWork({ id: "https://openalex.org/W1", title: "Gu&#xe9;rin", authorships: [{ author: { display_name: "René Gu&#xe9;rin" } }], primary_location: { source: { display_name: "Eye &amp; Vision" } }, abstract_inverted_index: { "Gu&#xe9;rin": [0], "p&#x2009;&lt;&#x2009;0.05": [1], "and": [2], ">": [3] } })!;
    expect(oa).toMatchObject({ title: "Guérin", journal: "Eye & Vision", abstract: "Guérin p < 0.05 and >", authors: [{ family: "Guérin", given: "René" }] });
    const eu = europepmc.parseResult({ id: "1", source: "MED", title: "Gu&#xe9;rin.", abstractText: "<h4>Aims</h4>Low&#xa0;vision", authorList: { author: [{ lastName: "Gu&#xe9;rin", firstName: "Ren&#xe9;" }] }, journalInfo: { journal: { title: "Eye &amp; Vision" } } })!;
    expect(eu).toMatchObject({ title: "Guérin", journal: "Eye & Vision", abstract: "Aims: Low vision", authors: [{ family: "Guérin", given: "René" }] });
    const sem = s2.parsePaper({ paperId: "p", title: "Gu&#xe9;rin", abstract: "Low&#x2009;vision", venue: "Eye &amp; Vision", authors: [{ name: "Ren&#xe9; Gu&#xe9;rin" }] })!;
    expect(sem).toMatchObject({ title: "Guérin", journal: "Eye & Vision", abstract: "Low vision", authors: [{ family: "Guérin", given: "René" }] });
    const pm = pubmed.parseDoc({ uid: "7", title: "Gu&#xe9;rin", fulljournalname: "Eye &amp; vision", authors: [{ name: "Gu&#xe9;rin R", authtype: "Author" }] })!;
    expect(pm).toMatchObject({ title: "Guérin", journal: "Eye & vision", authors: [{ family: "Guérin", given: "R" }] });
  });
});
