import { normalizeDoi } from "../refs/model";
import * as crossref from "./crossref";
import * as openalex from "./openalex";
import * as pubmed from "./pubmed";
import * as europepmc from "./europepmc";
import * as s2 from "./semanticscholar";
import { sameWork } from "./explorer-state";
import { questionTerms } from "./plain-question";
import { LiteratureError, OPENALEX_ID, SOURCE_INFO, clampPage, isRanked, type LitSource, type SearchParams, type SearchResult, type SourceOutcome, type Work } from "./types";

export type Env = {
  fetch?: typeof fetch;
  openAlexKey?: string;
  ncbiKey?: string;
  /** A contact address for Crossref's polite pool. Only sent when the site owner has configured one. */
  mailto?: string;
  /** Semantic Scholar key. Without one, requests share Semantic Scholar's pool for anonymous callers. */
  s2Key?: string;
  timeoutMs?: number;
  /** First wait before asking Semantic Scholar again after it limited a keyed request; each further wait is doubled. */
  retryDelayMs?: number;
  /** Orders a page of combined results by how closely each paper matches the search (rank-results.ts). Without it, the databases take turns. */
  rank?: (searched: string, works: Work[]) => Promise<Work[]>;
};

export const envFromProcess = (): Env => ({
  openAlexKey: process.env.OPENALEX_API_KEY || undefined,
  ncbiKey: process.env.NCBI_API_KEY || undefined,
  mailto: process.env.LITERATURE_MAILTO || undefined,
  s2Key: process.env.SEMANTIC_SCHOLAR_API_KEY || undefined,
});

const UA = "ToProt/1.0 (https://www.toprot.org; research reference tool)";

/**
 * Semantic Scholar allows one request a second for a key, so two at once (a combined search and a save) can be turned away.
 * With a key, a refused request is asked again with exponential backoff, after 1 s and then 2 s, and then given up, so a
 * busy Semantic Scholar adds at most about 3 s to a search. Without a key the shared pool is busy for minutes at a time, so
 * asking again only delays the answer.
 */
export const S2_BACKOFF_STEPS = 2;

async function get(url: string, source: keyof typeof SOURCE_INFO, env: Env, as: "json" | "text" = "json", body?: unknown): Promise<unknown> {
  const base = env.retryDelayMs ?? 1000;
  for (let attempt = 0; ; attempt++) {
    try {
      return await getOnce(url, source, env, as, body);
    } catch (e) {
      const retry = source === "semanticscholar" && env.s2Key && e instanceof LiteratureError && e.status === 429 && attempt < S2_BACKOFF_STEPS;
      if (!retry) throw e;
      await new Promise((r) => setTimeout(r, base * 2 ** attempt));
    }
  }
}

async function getOnce(url: string, source: keyof typeof SOURCE_INFO, env: Env, as: "json" | "text", body?: unknown): Promise<unknown> {
  const f = env.fetch ?? fetch;
  const name = SOURCE_INFO[source].name;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), env.timeoutMs ?? 12000);
  let res: Response;
  try {
    const headers: Record<string, string> = { "User-Agent": UA, Accept: as === "json" ? "application/json" : "text/xml" };
    if (source === "semanticscholar" && env.s2Key) headers["x-api-key"] = env.s2Key;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    res = await f(url, { headers, signal: ctl.signal, cache: "no-store", ...(body !== undefined ? { method: "POST", body: JSON.stringify(body) } : {}) });
  } catch (e) {
    throw new LiteratureError((e as Error).name === "AbortError" ? `${name} did not respond in time. Try again, or use another source.` : `Could not reach ${name}. Try again, or use another source.`, 504);
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 429) {
    const retry = parseInt(res.headers.get("retry-after") ?? "", 10);
    throw new LiteratureError(`${name} is limiting requests right now. Wait a minute and try again, or use another source.`, 429, Number.isFinite(retry) ? retry : 60);
  }
  if (res.status === 404) throw new LiteratureError(`${name} has no record for that request.`, 404);
  if (!res.ok) throw new LiteratureError(`${name} returned an error (${res.status}). Try again later, or use another source.`, 502);
  try {
    return as === "json" ? await res.json() : await res.text();
  } catch {
    throw new LiteratureError(`${name} returned a response that could not be read.`, 502);
  }
}

/** The search part of an API request, readable, for the search log: no paging, keys or contact address. */
function sentParams(url: string, keep: string[]): string {
  const q = new URL(url).searchParams;
  return keep.filter((k) => q.get(k)).map((k) => `${k}=${q.get(k)}`).join("&");
}

const hasQuery = (p: SearchParams) =>
  [p.keywords, p.title, p.author, p.journal, p.doi, p.source === "pubmed" ? p.query : undefined].some((v) => v && v.trim())
  || (p.source === "openalex" && !!(p.citing || p.referencedBy));

/** Searches one database. A plain question is searched by its topic words, and by its meaning where the database can. */
export async function searchLiterature(params: SearchParams, env: Env = envFromProcess()): Promise<SearchResult> {
  const terms = params.query?.trim() ? null : questionTerms(params.keywords);
  if (!terms) return searchOne(params, env);
  if (params.source === "openalex") {
    const page = clampPage(params.page, 1, 400, 1), pageSize = clampPage(params.pageSize, 1, 25, 20);
    const question = params.keywords!.trim();
    const url = openalex.buildSemanticUrl(question, { ...params, page, pageSize }, env.openAlexKey);
    if (url) {
      try {
        // Past the last of its papers there is nothing to ask for.
        const { total, works } = (page - 1) * pageSize >= openalex.SEMANTIC_MAX ? { total: openalex.SEMANTIC_MAX, works: [] }
          : openalex.parseWorks((await get(url, "openalex", env)) as Parameters<typeof openalex.parseWorks>[0]);
        return { source: "openalex", total: Math.min(total, openalex.SEMANTIC_MAX), page, pageSize, works, notes: [], ranked: true, searchedAs: terms, sentQuery: sentParams(url, ["search.semantic", "filter"]) };
      } catch (e) {
        // On the first page the topic words are searched instead; a later page must not mix two searches.
        if (page > 1) throw e;
      }
    }
  }
  return { ...(await searchOne({ ...params, keywords: terms }, env)), searchedAs: terms };
}

async function searchOne(params: SearchParams, env: Env): Promise<SearchResult> {
  if (!hasQuery(params)) throw new LiteratureError("Enter a keyword, title, author, journal or DOI to search.", 400);
  const p: SearchParams = { ...params, page: clampPage(params.page, 1, 400, 1), pageSize: clampPage(params.pageSize, 1, 25, 20) };
  if (p.yearFrom && p.yearTo && p.yearFrom > p.yearTo) throw new LiteratureError("The first year must not be after the last year.", 400);

  if (p.source === "openalex") {
    let sourceId: string | undefined;
    const notes: string[] = [];
    if (p.journal?.trim()) {
      const lookup = (await get(openalex.buildSourceLookupUrl(p.journal, env.openAlexKey), "openalex", env)) as { results?: { id?: string; display_name?: string }[] };
      const hit = lookup.results?.[0];
      if (!hit?.id) return { source: "openalex", total: 0, page: p.page!, pageSize: p.pageSize!, works: [], notes: [`OpenAlex has no journal matching "${p.journal.trim()}".`] };
      sourceId = hit.id.replace("https://openalex.org/", "");
      notes.push(`Journal filter matched "${hit.display_name}". If that is not the journal you meant, give its full title.`);
    }
    const { url, notes: n } = openalex.buildWorksUrl(p, { apiKey: env.openAlexKey, sourceId });
    const json = (await get(url, "openalex", env)) as Parameters<typeof openalex.parseWorks>[0];
    const { total, works } = openalex.parseWorks(json);
    return { source: "openalex", total, page: p.page!, pageSize: p.pageSize!, works, notes: [...notes, ...n], sentQuery: sentParams(url, ["filter", "search"]) };
  }

  if (p.source === "europepmc") {
    const { query, notes } = europepmc.buildQuery(p);
    if (!query) throw new LiteratureError("Enter a keyword, title, author, journal or DOI to search.", 400);
    const page = p.page!;
    if (page > europepmc.EPMC_MAX_PAGE) throw new LiteratureError(`Europe PMC results can be paged to page ${europepmc.EPMC_MAX_PAGE} here. Narrow the search to see more.`, 400);
    // Reach the page wanted with one id-only request covering every record before it (its cursor points past them), then
    // fetch that page in full. Two requests for any page, where stepping page by page took one per page.
    let cursor = "*";
    if (page > 1) {
      const skip = (page - 1) * p.pageSize!;
      const step = (await get(europepmc.buildSearchUrl(query, { pageSize: skip, cursor, idsOnly: true }), "europepmc", env)) as europepmc.EResponse;
      if (!step.nextCursorMark || step.nextCursorMark === cursor || (step.hitCount ?? 0) <= skip) return { source: "europepmc", total: step.hitCount ?? 0, page, pageSize: p.pageSize!, works: [], notes, sentQuery: query, webUrl: europepmc.epmcWebUrl(query) };
      cursor = step.nextCursorMark;
    }
    const { total, works } = europepmc.parseSearch((await get(europepmc.buildSearchUrl(query, { pageSize: p.pageSize!, cursor }), "europepmc", env)) as europepmc.EResponse);
    return { source: "europepmc", total, page, pageSize: p.pageSize!, works, notes: p.fullText ? [...notes, "Full texts were searched too, so papers that only mention a term in passing are included."] : notes, sentQuery: query, webUrl: europepmc.epmcWebUrl(query) };
  }

  if (p.source === "semanticscholar") {
    const notes: string[] = [];
    const doi = normalizeDoi(p.doi);
    if (doi) {
      try {
        const w = s2.parsePaper((await get(s2.buildPaperUrl(`DOI:${doi}`), "semanticscholar", env)) as s2.S2Paper);
        return { source: "semanticscholar", total: w ? 1 : 0, page: 1, pageSize: p.pageSize!, works: w ? [w] : [], notes, sentQuery: `DOI:${doi}` };
      } catch (e) {
        if (e instanceof LiteratureError && e.status === 404) return { source: "semanticscholar", total: 0, page: 1, pageSize: p.pageSize!, works: [], notes: ["Semantic Scholar has no record with that DOI."], sentQuery: `DOI:${doi}` };
        throw e;
      }
    }
    const built = s2.buildSearchUrl(p);
    if (!built) throw new LiteratureError("Semantic Scholar needs keywords or title words to search.", 400);
    if ((p.page! - 1) * p.pageSize! >= s2.S2_MAX_RESULTS) throw new LiteratureError(`Semantic Scholar can page through its first ${s2.S2_MAX_RESULTS.toLocaleString("en-GB")} results only. Narrow the search to see more.`, 400);
    const { total, works } = s2.parseSearch((await get(built.url, "semanticscholar", env)) as Parameters<typeof s2.parseSearch>[0]);
    return { source: "semanticscholar", total, page: p.page!, pageSize: p.pageSize!, works, notes: [...notes, ...built.notes], sentQuery: built.query, webUrl: s2.s2WebUrl(built.query) };
  }

  if (p.source === "crossref") {
    const { url, notes } = crossref.buildWorksUrl(p, env.mailto);
    const json = (await get(url, "crossref", env)) as Parameters<typeof crossref.parseWorks>[0];
    const { total, works } = crossref.parseWorks(json);
    return { source: "crossref", total, page: p.page!, pageSize: p.pageSize!, works, notes, sentQuery: sentParams(url, ["query.bibliographic", "query.title", "query.author", "query.container-title", "filter"]) };
  }

  const built = pubmed.buildEsearchUrl(p, env.ncbiKey);
  if (!built) throw new LiteratureError("Enter a keyword, title, author, journal or DOI to search.", 400);
  const es = pubmed.parseEsearch((await get(built.url, "pubmed", env)) as Parameters<typeof pubmed.parseEsearch>[0]);
  if (es.error) throw new LiteratureError(`PubMed could not run that search: ${es.error}`, 400);
  const meta = { notes: [...built.notes, ...es.warnings], queryTranslation: es.translation, sentQuery: built.term, webUrl: pubmed.pubmedWebUrl(built.term) };
  if (!es.ids.length) return { source: "pubmed", total: es.total, page: p.page!, pageSize: p.pageSize!, works: [], ...meta };
  const sum = (await get(pubmed.buildEsummaryUrl(es.ids, env.ncbiKey), "pubmed", env)) as Parameters<typeof pubmed.parseEsummary>[0];
  const works = pubmed.parseEsummary(sum, es.ids);
  // All the page's abstracts in one request. If it fails, the results still show and each abstract can be opened on its own.
  try {
    const abstracts = pubmed.parseEfetchAbstracts((await get(pubmed.buildEfetchUrl(es.ids, env.ncbiKey), "pubmed", env, "text")) as string);
    for (const w of works) if (w.pmid && abstracts[w.pmid]) w.abstract = abstracts[w.pmid];
  } catch { /* abstracts stay on demand */ }
  return { source: "pubmed", total: es.total, page: p.page!, pageSize: p.pageSize!, works, ...meta };
}

/** Each database's page size in a combined search, so one page shows up to this many from each before duplicates are merged. */
export const ALL_PAGE_SIZE = 10;

/**
 * Search several databases at once. Each runs on its own, so one that fails or is busy does not stop the others. The pages
 * are merged by taking each database's results in turn by rank, then ordered by how closely each paper matches the search when the
 * caller gives a ranker and the sort is by relevance. A paper found by more than one database is shown once,
 * completed with what the others knew about it and marked with every database that found it.
 */
export async function searchAll(params: Omit<SearchParams, "source">, sources: LitSource[], env: Env = envFromProcess()): Promise<SearchResult> {
  const list = [...new Set(sources)].filter((s) => s in SOURCE_INFO);
  if (!list.length) throw new LiteratureError("Choose at least one database.", 400);
  const p = { ...params, page: clampPage(params.page, 1, 400, 1), pageSize: ALL_PAGE_SIZE };
  // Fields a source cannot use are dropped for that source rather than failing the whole search.
  const runs = await Promise.allSettled(list.map((source) => searchLiterature({ ...p, source, query: undefined, articleType: undefined, studyType: undefined, countries: undefined, citing: undefined, referencedBy: undefined }, env)));
  const perSource: SourceOutcome[] = [];
  const pages: Work[][] = [];
  runs.forEach((r, i) => {
    const source = list[i];
    if (r.status === "fulfilled") {
      perSource.push({ source, total: r.value.total, sentQuery: r.value.sentQuery, webUrl: r.value.webUrl, queryTranslation: r.value.queryTranslation, ...(r.value.ranked ? { ranked: true } : {}), notes: r.value.notes });
      pages.push(r.value.works);
    } else {
      const e = r.reason;
      perSource.push({ source, total: 0, notes: [], error: e instanceof LiteratureError ? e.message : `${SOURCE_INFO[source].name} could not be searched.`, errorStatus: e instanceof LiteratureError ? e.status : 500 });
      pages.push([]);
    }
  });
  if (perSource.every((o) => o.error)) {
    const first = runs.find((r): r is PromiseRejectedResult => r.status === "rejected")?.reason;
    if (first instanceof LiteratureError && first.status === 400) throw first;
    throw new LiteratureError("None of the databases could be searched right now. Try again in a minute.", 502);
  }
  const merged: Work[] = [];
  const longest = Math.max(0, ...pages.map((x) => x.length));
  for (let rank = 0; rank < longest; rank++) {
    for (const page of pages) {
      const w = page[rank];
      if (!w) continue;
      const i = merged.findIndex((m) => sameWork(m, w));
      if (i === -1) merged.push({ ...w, foundIn: [w.source] });
      else {
        const found = new Set([...(merged[i].foundIn ?? [merged[i].source]), w.source]);
        merged[i] = { ...mergeWork(merged[i], w), foundIn: list.filter((x) => found.has(x)) };
      }
    }
  }
  const searchedAs = questionTerms(params.keywords) ?? undefined;
  const about = [searchedAs ?? params.keywords, params.title].filter((x) => x?.trim()).join(" ");
  let works = merged;
  if (env.rank && about && (params.sort ?? "relevance") === "relevance") {
    try { works = await env.rank(searchedAs ? params.keywords! : about, merged); } catch { /* the databases' own order stays */ }
  }
  const notes = perSource.some((o) => o.source === "semanticscholar" && !o.error) && (p.author?.trim() || p.journal?.trim())
    ? ["Semantic Scholar cannot limit by author or journal, so its results ignore those fields."] : [];
  return { source: "all", total: perSource.reduce((n, o) => n + (isRanked(o) ? 0 : o.total), 0), page: p.page, pageSize: ALL_PAGE_SIZE, works, notes, perSource, ...(searchedAs ? { searchedAs } : {}) };
}

/** The abstract for one PubMed record, fetched on demand. Returns undefined when PubMed has none. */
export async function fetchPubmedAbstract(pmid: string, env: Env = envFromProcess()): Promise<string | undefined> {
  if (!/^\d{1,9}$/.test(pmid)) throw new LiteratureError("That is not a valid PubMed ID.", 400);
  const xml = (await get(pubmed.buildEfetchUrl(pmid, env.ncbiKey), "pubmed", env, "text")) as string;
  return pubmed.parseEfetchAbstract(xml);
}

export type WorkRef = {
  doi?: string; pmid?: string; openalexId?: string; epmcId?: string; s2Id?: string;
  /** Where the record was found, so it is fetched from there first. */
  source?: LitSource;
};

const filled = <T,>(v: T | undefined | null) => v !== undefined && v !== null && !(Array.isArray(v) && !v.length) && v !== "";

/**
 * Fill the gaps in a record with what another source says about the same work. Nothing the first source supplied is
 * replaced; the one exception is a free copy, which is taken from whichever source reports one, and a retraction, which
 * any source can report.
 */
export function mergeWork(base: Work, extra: Partial<Work>): Work {
  const out: Work = { ...base };
  const keys = ["doi", "pmid", "openalexId", "abstract", "publicationTypes", "keywords", "issn", "language", "volume", "issue", "pages", "publisher", "citedBy", "referencesCount", "month", "journal", "epmcId", "s2Id"] as const;
  for (const k of keys) if (!filled(out[k]) && filled(extra[k])) (out as Record<string, unknown>)[k] = extra[k];
  if (extra.openAccess && (!out.openAccess || (!out.openAccess.isOa && extra.openAccess.isOa) || (out.openAccess.isOa && !out.openAccess.url && extra.openAccess.url))) out.openAccess = extra.openAccess;
  if (extra.isRetracted) out.isRetracted = true;
  return out;
}

/**
 * Re-fetch one record from its authoritative source so what is saved to a project comes from a bibliographic source, not
 * from whatever the browser sent. The source the record was found in is asked first; without one, a DOI goes to Crossref
 * then OpenAlex, a PubMed ID to PubMed and an OpenAlex ID to OpenAlex. The record is then completed from the other sources
 * by the same identifiers (abstract, PubMed ID, PubMed's study types, free copy, retraction), so a paper saved from PubMed
 * keeps its PMID and abstract even when it has a DOI. A source that fails while completing the record is skipped.
 */
export async function fetchVerifiedWork(ref: WorkRef, env: Env = envFromProcess()): Promise<Work | null> {
  const doi = normalizeDoi(ref.doi);
  const pmid = ref.pmid && /^\d{1,9}$/.test(ref.pmid) ? ref.pmid : undefined;
  const oaId = ref.openalexId && OPENALEX_ID.test(ref.openalexId) ? ref.openalexId : undefined;
  const byCrossref = async () => crossref.parseWork(((await get(crossref.buildWorkUrl(doi!, env.mailto), "crossref", env)) as { message?: Parameters<typeof crossref.parseWork>[0] }).message ?? {});
  const byOpenAlex = async (id: string) => openalex.parseWork((await get(openalex.buildWorkByIdUrl(id, env.openAlexKey), "openalex", env)) as Parameters<typeof openalex.parseWork>[0]);
  const epmcQuery = ref.epmcId ? europepmc.idQuery(ref.epmcId) : null;
  const byEuropePmc = async () => europepmc.parseSearch((await get(europepmc.buildSearchUrl(epmcQuery!, { pageSize: 1, cursor: "*" }), "europepmc", env)) as europepmc.EResponse).works[0] ?? null;
  const s2Id = ref.s2Id && /^[0-9a-f]{40}$/i.test(ref.s2Id) ? ref.s2Id : undefined;
  const byS2 = async () => s2.parsePaper((await get(s2.buildPaperUrl(s2Id!), "semanticscholar", env)) as s2.S2Paper);
  const byPubmed = async (id: string) => pubmed.parseEsummary((await get(pubmed.buildEsummaryUrl([id], env.ncbiKey), "pubmed", env)) as Parameters<typeof pubmed.parseEsummary>[0], [id])[0] ?? null;

  const crossrefDoi = doi ? [() => byCrossref()] : [];
  const openalexDoi = doi ? [() => byOpenAlex(`doi:${doi}`)] : [];
  const pubmedId = pmid ? [() => byPubmed(pmid)] : [];
  const openalexId = oaId ? [() => byOpenAlex(oaId)] : [];
  // A preprint or other record with no DOI or PMID can still be verified by the database's own id.
  const ownIds = [...(epmcQuery ? [byEuropePmc] : []), ...(s2Id ? [byS2] : [])];
  // The source the record came from goes first, by its own identifier when it has one.
  const tries =
    ref.source === "pubmed" ? [...pubmedId, ...crossrefDoi, ...openalexDoi, ...openalexId, ...ownIds]
    : ref.source === "openalex" ? [...openalexId, ...openalexDoi, ...crossrefDoi, ...pubmedId, ...ownIds]
    : ref.source === "europepmc" && epmcQuery ? [byEuropePmc, ...pubmedId, ...crossrefDoi, ...openalexDoi, ...openalexId, ...(s2Id ? [byS2] : [])]
    : [...crossrefDoi, ...openalexDoi, ...pubmedId, ...openalexId, ...ownIds];

  let lastError: unknown;
  let work: Work | null = null;
  for (const t of tries) {
    try { work = await t(); if (work) break; } catch (e) { lastError = e; if (e instanceof LiteratureError && e.status === 429) throw e; }
  }
  if (!work) {
    if (lastError instanceof LiteratureError && lastError.status !== 404) throw lastError;
    return null;
  }

  // Complete the record. Each step is best-effort: the record is already verified. PubMed is asked before OpenAlex when the
  // PMID is known, so PubMed's own structured abstract is kept for a PubMed record.
  const quietly = async <T,>(f: () => Promise<T>): Promise<T | undefined> => { try { return await f(); } catch { return undefined; } };
  let askedPubmed = false;
  const fromPubmed = async () => {
    if (!work!.pmid || askedPubmed || (work!.abstract && work!.publicationTypes)) return;
    askedPubmed = true;
    const id = work!.pmid;
    const xml = await quietly(async () => (await get(pubmed.buildEfetchUrl(id, env.ncbiKey), "pubmed", env, "text")) as string);
    if (!xml || !new RegExp(`<PMID[^>]*>${id}</PMID>`).test(xml)) return;
    const rec = pubmed.parseEfetchRecord(xml);
    work = mergeWork(work!, { abstract: rec.abstract, publicationTypes: rec.publicationTypes, isRetracted: rec.isRetracted, openAccess: rec.pmcUrl ? { isOa: true, status: "pmc", url: rec.pmcUrl } : undefined });
  };
  await fromPubmed();
  if (work.source !== "openalex" && (work.doi || oaId)) {
    const oa = await quietly(() => byOpenAlex(oaId ?? `doi:${work!.doi}`));
    // Only a record with the same DOI is the same work.
    if (oa && (!work.doi || oa.doi === work.doi)) work = mergeWork(work, oa);
  }
  await fromPubmed();
  return work;
}

/**
 * Which of these records are known to be retracted: DOIs are checked in OpenAlex (which takes retractions from the Retraction
 * Watch database), PubMed IDs in PubMed (its "Retracted Publication" type). A record not found is not reported as retracted.
 */
export async function findRetracted(ids: { dois: string[]; pmids: string[] }, env: Env = envFromProcess()): Promise<{ dois: Set<string>; pmids: Set<string>; checked: number }> {
  const dois = [...new Set(ids.dois.map((d) => normalizeDoi(d)).filter((d): d is string => !!d && !/[|,]/.test(d)))];
  const pmids = [...new Set(ids.pmids.filter((p) => /^\d{1,9}$/.test(p)))];
  const out = { dois: new Set<string>(), pmids: new Set<string>(), checked: 0 };
  for (let i = 0; i < dois.length; i += 50) {
    const batch = dois.slice(i, i + 50);
    const q = new URLSearchParams({ filter: `doi:${batch.join("|")},is_retracted:true`, select: "id,doi", "per-page": "50" });
    if (env.openAlexKey) q.set("api_key", env.openAlexKey);
    const json = (await get(`${openalex.OPENALEX_BASE}/works?${q.toString()}`, "openalex", env)) as { results?: { doi?: string | null }[] };
    for (const r of json.results ?? []) { const d = normalizeDoi(r.doi); if (d) out.dois.add(d); }
    out.checked += batch.length;
  }
  for (let i = 0; i < pmids.length; i += 200) {
    const batch = pmids.slice(i, i + 200);
    const json = (await get(pubmed.buildEsummaryUrl(batch, env.ncbiKey), "pubmed", env)) as Parameters<typeof pubmed.parseEsummary>[0];
    for (const w of pubmed.parseEsummary(json, batch)) if (w.isRetracted && w.pmid) out.pmids.add(w.pmid);
    out.checked += batch.length;
  }
  return out;
}

export type VerifiedOutcome = { work: Work | null; error?: LiteratureError };

const chunks = <T,>(xs: T[], n: number): T[][] => { const out: T[][] = []; for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n)); return out; };

/**
 * The same as fetchVerifiedWork for many records, with the lookups batched: OpenAlex by DOI and by id (50 a request),
 * PubMed summaries and abstracts (200 a request), Europe PMC by its own ids in one query and Semantic Scholar in one batch
 * request. Each record is taken from the database it was found in first and completed from the others, as one at a time.
 * A record the batches cannot settle (a Crossref result, or one whose batch failed) is fetched on its own; a rate limit
 * there stops the rest, which are reported as not reached.
 */
export async function fetchVerifiedWorks(refs: WorkRef[], env: Env = envFromProcess()): Promise<VerifiedOutcome[]> {
  const clean = refs.map((r) => ({
    ...r,
    doi: normalizeDoi(r.doi),
    pmid: r.pmid && /^\d{1,9}$/.test(r.pmid) ? r.pmid : undefined,
    openalexId: r.openalexId && OPENALEX_ID.test(r.openalexId) ? r.openalexId : undefined,
    epmcId: r.epmcId && europepmc.idQuery(r.epmcId) ? r.epmcId : undefined,
    s2Id: r.s2Id && /^[0-9a-f]{40}$/i.test(r.s2Id) ? r.s2Id : undefined,
  }));
  const quietly = async <T,>(f: () => Promise<T>): Promise<T | undefined> => { try { return await f(); } catch { return undefined; } };
  const batched = clean.filter((r) => r.source && r.source !== "crossref");

  const oaByDoi = new Map<string, Work>(), oaById = new Map<string, Work>();
  const pmSummary = new Map<string, Work>(), pmRecord = new Map<string, ReturnType<typeof pubmed.parseEfetchRecord>>();
  const epmc = new Map<string, Work>(), s2map = new Map<string, Work>();

  const oaFetch = async (filter: string) => {
    const q = new URLSearchParams({ filter, select: openalex.SELECT, "per-page": "50" });
    if (env.openAlexKey) q.set("api_key", env.openAlexKey);
    const json = (await get(`${openalex.OPENALEX_BASE}/works?${q.toString()}`, "openalex", env)) as Parameters<typeof openalex.parseWorks>[0];
    for (const w of openalex.parseWorks(json).works) { if (w.doi) oaByDoi.set(w.doi, w); if (w.openalexId) oaById.set(w.openalexId, w); }
  };
  const efetchAll = async (ids: string[]) => {
    for (const part of chunks(ids, 200)) {
      const xml = await quietly(async () => (await get(pubmed.buildEfetchUrl(part, env.ncbiKey), "pubmed", env, "text")) as string);
      for (const [, block] of (xml ?? "").matchAll(/<PubmedArticle>([\s\S]*?)<\/PubmedArticle>/g)) {
        const id = /<MedlineCitation[^>]*>\s*<PMID[^>]*>(\d+)<\/PMID>/.exec(block)?.[1];
        if (id) pmRecord.set(id, pubmed.parseEfetchRecord(block));
      }
    }
  };

  const dois = [...new Set(batched.map((r) => r.doi).filter((d): d is string => !!d && !/[|,]/.test(d)))];
  const oaIds = [...new Set(batched.map((r) => r.openalexId).filter((x): x is string => !!x))];
  const pmids = [...new Set(batched.map((r) => r.pmid).filter((x): x is string => !!x))];
  const epmcIds = [...new Set(batched.filter((r) => r.source === "europepmc").map((r) => r.epmcId).filter((x): x is string => !!x))];
  const s2Ids = [...new Set(batched.filter((r) => r.source === "semanticscholar").map((r) => r.s2Id).filter((x): x is string => !!x))];
  await Promise.all([
    ...chunks(dois, 50).map((part) => quietly(() => oaFetch(`doi:${part.join("|")}`))),
    ...chunks(oaIds, 50).map((part) => quietly(() => oaFetch(`openalex:${part.join("|")}`))),
    ...chunks(pmids, 200).map((part) => quietly(async () => {
      const json = (await get(pubmed.buildEsummaryUrl(part, env.ncbiKey), "pubmed", env)) as Parameters<typeof pubmed.parseEsummary>[0];
      for (const w of pubmed.parseEsummary(json, part)) if (w.pmid) pmSummary.set(w.pmid, w);
    })),
    ...chunks(epmcIds, 25).map((part) => quietly(async () => {
      const query = part.map((id) => `(${europepmc.idQuery(id)})`).join(" OR ");
      const res = europepmc.parseSearch((await get(europepmc.buildSearchUrl(query, { pageSize: part.length, cursor: "*" }), "europepmc", env)) as europepmc.EResponse);
      for (const w of res.works) if (w.epmcId) epmc.set(w.epmcId, w);
    })),
    ...chunks(s2Ids, 100).map((part) => quietly(async () => {
      const json = (await get(s2.buildBatchUrl(), "semanticscholar", env, "json", { ids: part })) as (s2.S2Paper | null)[];
      for (const p of Array.isArray(json) ? json : []) { const w = p ? s2.parsePaper(p) : null; if (w?.s2Id) s2map.set(w.s2Id, w); }
    })),
  ]);

  // The record each item is based on, from its own database first, as fetchVerifiedWork orders them.
  const bases: (Work | null)[] = clean.map((r) => {
    if (!r.source || r.source === "crossref") return null;
    const oa = (r.openalexId && oaById.get(r.openalexId)) || (r.doi && oaByDoi.get(r.doi)) || null;
    const pm = (r.pmid && pmSummary.get(r.pmid)) || null;
    if (r.source === "pubmed") return pm ?? oa;
    if (r.source === "openalex") return oa ?? pm;
    if (r.source === "europepmc") return (r.epmcId && epmc.get(r.epmcId)) || pm || oa;
    return oa ?? pm ?? ((r.s2Id && s2map.get(r.s2Id)) || null);
  });

  // PubMed records for PMIDs that OpenAlex or Europe PMC supplied, so their abstracts and study types can be added.
  const learned = new Set<string>();
  for (const b of bases) {
    const extraPmid = b?.pmid ?? (b?.doi ? oaByDoi.get(b.doi)?.pmid : undefined);
    if (extraPmid) learned.add(extraPmid);
  }
  await efetchAll([...learned].filter((id) => !pmRecord.has(id)));

  const out: VerifiedOutcome[] = [];
  let stopped: LiteratureError | undefined;
  for (let i = 0; i < clean.length; i++) {
    let work = bases[i];
    if (!work) {
      if (stopped) { out.push({ work: null, error: stopped }); continue; }
      try { out.push({ work: await fetchVerifiedWork(refs[i], env) }); }
      catch (e) {
        const err = e instanceof LiteratureError ? e : new LiteratureError("The source could not be reached.", 502);
        if (err.status === 429) stopped = err;
        out.push({ work: null, error: err });
      }
      continue;
    }
    // PubMed before OpenAlex, so a PubMed record keeps PubMed's own structured abstract.
    const fromPubmed = (w: Work) => { const rec = w.pmid ? pmRecord.get(w.pmid) : undefined; return rec ? mergeWork(w, { abstract: rec.abstract, publicationTypes: rec.publicationTypes, isRetracted: rec.isRetracted, openAccess: rec.pmcUrl ? { isOa: true, status: "pmc", url: rec.pmcUrl } : undefined }) : w; };
    work = fromPubmed(work);
    if (work.source !== "openalex" && work.doi) { const oa = oaByDoi.get(work.doi); if (oa) work = fromPubmed(mergeWork(work, oa)); }
    out.push({ work });
  }
  return out;
}

