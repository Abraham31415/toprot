import { decodeCodes, normalizeDoi, stripMarkup, type Person } from "../refs/model";
import { clampPage, type SearchParams, type Work } from "./types";

// Europe PMC's REST search (https://europepmc.org/RestfulWebService). Free, no key. Pages are reached with a cursor
// (nextCursorMark), so page n is found by stepping through the pages before it with id-only requests.

export const EPMC_BASE = "https://www.ebi.ac.uk/europepmc/webservices/rest";

/** Deepest page reachable by stepping the cursor. Beyond it the search should be narrowed. */
export const EPMC_MAX_PAGE = 25;

/** Text inside a field, with Europe PMC's query syntax removed so it is searched as words. */
const plain = (s: string) => s.replace(/["()[\]:{}^~*?\\/]/g, " ").replace(/\s+/g, " ").trim();

function balanced(s: string): boolean {
  let d = 0;
  for (const ch of s) { if (ch === "(") d++; else if (ch === ")" && --d < 0) return false; }
  return d === 0;
}

/** Keywords keep quotes, brackets and AND/OR/NOT, as in PubMed's simple form. Field tags and anything unbalanced are removed. */
export function epmcKeywords(raw: string, notes: string[]): string {
  let s = raw.replace(/[[\]{}^~\\]/g, " ");
  if (s.includes(":")) { s = s.replace(/:/g, " "); notes.push("Field tags are not read in the keywords, so the colons were removed."); }
  if ((s.match(/"/g) ?? []).length % 2 === 1) { s = s.replace(/"/g, " "); notes.push("A quotation mark was not closed, so the keywords were searched as separate words."); }
  if (!balanced(s)) { s = s.replace(/[()]/g, " "); notes.push("The brackets in the keywords did not match, so they were removed."); }
  return s.replace(/\(\s*\)/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * Keywords are matched in titles and abstracts. Matched anywhere in the full text, Europe PMC puts recent papers that mention the words
 * once ahead of the papers about them, so that is a choice (fullText), not the default.
 */
export function buildQuery(p: SearchParams): { query: string; notes: string[] } {
  const parts: string[] = [];
  const notes: string[] = [];
  const doi = normalizeDoi(p.doi);
  if (p.doi?.trim() && !doi) notes.push("The DOI was not in a recognised form (10.xxxx/...), so it was ignored.");
  if (doi) parts.push(`DOI:"${doi}"`);
  if (p.keywords?.trim()) { const k = epmcKeywords(p.keywords, notes); if (k) parts.push(p.fullText ? `(${k})` : `TITLE_ABS:(${k})`); }
  if (p.title?.trim()) { const t = plain(p.title); if (t) parts.push(`TITLE:(${t})`); }
  if (p.author?.trim()) { const a = plain(p.author); if (a) parts.push(`AUTH:"${a}"`); }
  if (p.journal?.trim()) { const j = plain(p.journal); if (j) parts.push(`JOURNAL:"${j}"`); }
  if (p.yearFrom || p.yearTo) parts.push(`FIRST_PDATE:[${p.yearFrom ?? 1000} TO ${p.yearTo ?? 3000}]`);
  if (p.openAccess) parts.push("OPEN_ACCESS:y");
  if (!parts.length) return { query: "", notes };
  const sort = p.sort === "newest" ? " sort_date:y" : p.sort === "cited" ? " sort_cited:y" : "";
  return { query: parts.join(" AND ") + sort, notes };
}

/** Europe PMC returns at most this many records a request; an id-only request is used to skip that many at once. */
const EPMC_MAX_ROWS = 1000;

export function buildSearchUrl(query: string, opts: { pageSize: number; cursor: string; idsOnly?: boolean }): string {
  const q = new URLSearchParams({
    query, format: "json", resultType: opts.idsOnly ? "idlist" : "core", pageSize: String(clampPage(opts.pageSize, 1, opts.idsOnly ? EPMC_MAX_ROWS : 100, 20)), cursorMark: opts.cursor, synonym: "true",
  });
  return `${EPMC_BASE}/search?${q.toString()}`;
}

/** The same search on the Europe PMC website. */
export const epmcWebUrl = (query: string) => `https://europepmc.org/search?${new URLSearchParams({ query }).toString()}`;

type EAuthor = { fullName?: string; firstName?: string; lastName?: string; initials?: string; collectiveName?: string };
export type EResult = {
  id?: string; source?: string; pmid?: string; pmcid?: string; doi?: string; title?: string; pubYear?: string; pageInfo?: string; abstractText?: string; language?: string;
  authorList?: { author?: EAuthor[] };
  journalInfo?: { volume?: string; issue?: string; yearOfPublication?: number; monthOfPublication?: number; journal?: { title?: string; issn?: string; essn?: string } };
  bookOrReportDetails?: { publisher?: string; yearOfPublication?: number };
  pubTypeList?: { pubType?: string[] };
  keywordList?: { keyword?: string[] };
  isOpenAccess?: string; inEPMC?: string; citedByCount?: number;
  fullTextUrlList?: { fullTextUrl?: { availability?: string; availabilityCode?: string; documentStyle?: string; site?: string; url?: string }[] };
};
export type EResponse = { hitCount?: number; nextCursorMark?: string; resultList?: { result?: EResult[] } };

function person(a: EAuthor): Person | null {
  if (a.lastName) return { family: decodeCodes(a.lastName), ...(a.firstName ? { given: decodeCodes(a.firstName) } : a.initials ? { given: a.initials.split("").join(". ") + "." } : {}) };
  if (a.collectiveName) return { literal: decodeCodes(a.collectiveName) };
  if (a.fullName) return { literal: decodeCodes(a.fullName) };
  return null;
}

/** Europe PMC abstracts carry HTML headings and markup; keep the text, with section headings as labels. */
const abstractText = (s?: string) => {
  if (!s) return undefined;
  const marked = s.replace(/<h4>(.*?)<\/h4>/gi, "\u0000$1: ").replace(/<\/p>\s*<p>/gi, "\u0000");
  const t = stripMarkup(marked).split("\u0000").map((x) => x.trim()).filter(Boolean).join("\n");
  return t || undefined;
};

export function parseResult(r: EResult): Work | null {
  const title = stripMarkup(r.title ?? "").replace(/\.$/, "");
  if (!r.id || !r.source || !title) return null;
  const doi = normalizeDoi(r.doi);
  const pmid = r.pmid && /^\d{1,9}$/.test(r.pmid) ? r.pmid : r.source === "MED" && /^\d{1,9}$/.test(r.id) ? r.id : undefined;
  const ji = r.journalInfo;
  const free = (r.fullTextUrlList?.fullTextUrl ?? []).find((u) => (u.availabilityCode === "OA" || u.availabilityCode === "F") && u.url);
  const pmcUrl = r.pmcid && (r.isOpenAccess === "Y" || r.inEPMC === "Y") ? `https://europepmc.org/article/PMC/${r.pmcid}` : undefined;
  const oaUrl = pmcUrl ?? free?.url;
  const preprint = r.source === "PPR";
  const year = ji?.yearOfPublication ?? (r.pubYear ? parseInt(r.pubYear, 10) : undefined) ?? r.bookOrReportDetails?.yearOfPublication;
  return {
    id: `europepmc:${r.source}:${r.id}`, source: "europepmc", type: preprint ? "article" : "article-journal", sourceType: preprint ? "preprint" : r.pubTypeList?.pubType?.[0],
    title, authors: (r.authorList?.author ?? []).map(person).filter((p): p is Person => p !== null),
    journal: stripMarkup(ji?.journal?.title ?? (preprint ? r.bookOrReportDetails?.publisher : "") ?? "") || undefined, year: Number.isFinite(year) ? year : undefined, month: ji?.monthOfPublication || undefined,
    volume: ji?.volume || undefined, issue: ji?.issue || undefined, pages: r.pageInfo || undefined, doi, pmid, issn: ji?.journal?.issn || ji?.journal?.essn || undefined,
    language: r.language, abstract: abstractText(r.abstractText), keywords: r.keywordList?.keyword?.length ? r.keywordList.keyword : undefined,
    citedBy: typeof r.citedByCount === "number" ? r.citedByCount : undefined, publicationTypes: r.pubTypeList?.pubType,
    isRetracted: r.pubTypeList?.pubType?.some((t) => /^retracted publication$/i.test(t)) ? true : undefined,
    landingUrl: doi ? `https://doi.org/${doi}` : `https://europepmc.org/article/${r.source}/${r.id}`,
    openAccess: oaUrl ? { isOa: true, status: pmcUrl ? "europepmc" : "free", url: oaUrl } : r.isOpenAccess === "N" ? { isOa: false } : undefined,
    epmcId: `${r.source}:${r.id}`,
  };
}

export function parseSearch(json: EResponse): { total: number; works: Work[]; next?: string } {
  const works = (json.resultList?.result ?? []).map(parseResult).filter((w): w is Work => w !== null);
  return { total: json.hitCount ?? works.length, works, next: json.nextCursorMark };
}

/** The query that fetches one record by Europe PMC's own id ("PPR:PPR123", "MED:12345"). */
export function idQuery(epmcId: string): string | null {
  const m = /^([A-Z]{3}):([A-Za-z0-9]{1,20})$/.exec(epmcId);
  return m ? `EXT_ID:${m[2]} AND SRC:${m[1]}` : null;
}
