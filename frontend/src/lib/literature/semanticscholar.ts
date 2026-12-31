import { decodeCodes, normalizeDoi, parsePersonName, stripMarkup, type RefType } from "../refs/model";
import { clampPage, type SearchParams, type Work } from "./types";

// Semantic Scholar's Academic Graph API (https://api.semanticscholar.org). Free; a key (SEMANTIC_SCHOLAR_API_KEY) gives a
// dedicated rate limit, without one requests share a pool with every other anonymous caller. Relevance search only takes
// plain words, and only the first 1,000 results can be paged through.

export const S2_BASE = "https://api.semanticscholar.org/graph/v1";
export const S2_MAX_RESULTS = 1000;

const FIELDS = ["paperId", "externalIds", "title", "abstract", "venue", "year", "publicationDate", "journal", "authors", "citationCount", "referenceCount", "isOpenAccess", "openAccessPdf", "publicationTypes"].join(",");

/** Semantic Scholar takes plain words: quotes, brackets, operators and symbols are dropped. */
const words = (s: string) => s.replace(/\b(AND|OR|NOT)\b/g, " ").replace(/[^\p{L}\p{N}\s'-]/gu, " ").replace(/\s+/g, " ").trim();

export function buildSearchUrl(p: SearchParams): { url: string; query: string; notes: string[] } | null {
  const notes: string[] = [];
  const query = words([p.keywords, p.title].filter(Boolean).join(" "));
  if (/\b(AND|OR|NOT)\b|["()]/.test(`${p.keywords ?? ""} ${p.title ?? ""}`)) notes.push("Semantic Scholar takes plain words, so quotes, brackets and AND/OR/NOT were ignored.");
  if (p.author?.trim() || p.journal?.trim()) notes.push("Semantic Scholar's search cannot limit by author or journal, so those fields were not used here.");
  if (p.sort && p.sort !== "relevance") notes.push("Semantic Scholar sorts by relevance only.");
  if (!query) return null;
  const size = clampPage(p.pageSize, 1, 100, 20);
  const offset = (clampPage(p.page, 1, 400, 1) - 1) * size;
  const q = new URLSearchParams({ query, offset: String(offset), limit: String(Math.max(1, Math.min(size, S2_MAX_RESULTS - offset))), fields: FIELDS });
  if (p.yearFrom || p.yearTo) q.set("year", `${p.yearFrom ?? ""}-${p.yearTo ?? ""}`);
  let url = `${S2_BASE}/paper/search?${q.toString()}`;
  if (p.openAccess) url += "&openAccessPdf";
  return { url, query, notes };
}

/** Many papers in one request: POST {"ids": [...]} returns them in order, with null for any not found. */
export const buildBatchUrl = () => `${S2_BASE}/paper/batch?fields=${FIELDS}`;
export const buildPaperUrl = (id: string) => `${S2_BASE}/paper/${encodeURIComponent(id)}?fields=${FIELDS}`;
export const s2WebUrl = (query: string) => `https://www.semanticscholar.org/search?${new URLSearchParams({ q: query }).toString()}`;

export type S2Paper = {
  paperId?: string; externalIds?: Record<string, string | number> | null; title?: string | null; abstract?: string | null; venue?: string | null; year?: number | null;
  publicationDate?: string | null; journal?: { name?: string; volume?: string; pages?: string } | null; authors?: { name?: string | null }[] | null;
  citationCount?: number | null; referenceCount?: number | null; isOpenAccess?: boolean | null; openAccessPdf?: { url?: string | null } | null; publicationTypes?: string[] | null;
};

const TYPE_MAP: Record<string, RefType> = { JournalArticle: "article-journal", Review: "article-journal", Conference: "paper-conference", Book: "book", BookSection: "chapter", Dataset: "other" };

export function parsePaper(p: S2Paper): Work | null {
  const title = stripMarkup(p.title ?? "");
  if (!p.paperId || !title) return null;
  const ext = p.externalIds ?? {};
  const doi = normalizeDoi(ext.DOI != null ? String(ext.DOI) : undefined);
  const pmid = ext.PubMed != null && /^\d{1,9}$/.test(String(ext.PubMed)) ? String(ext.PubMed) : undefined;
  const types = p.publicationTypes ?? [];
  const month = /^\d{4}-(\d{2})/.exec(p.publicationDate ?? "")?.[1];
  const pdf = p.openAccessPdf?.url || undefined;
  return {
    id: `semanticscholar:${p.paperId}`, source: "semanticscholar", type: TYPE_MAP[types[0] ?? ""] ?? "article-journal", sourceType: types.includes("Review") ? "Review" : types[0],
    title, authors: (p.authors ?? []).map((a) => a.name ?? "").filter(Boolean).map((n) => parsePersonName(decodeCodes(n))),
    journal: stripMarkup(p.journal?.name || p.venue || "") || undefined, year: p.year ?? undefined, month: month ? parseInt(month, 10) : undefined,
    volume: p.journal?.volume?.trim() || undefined, pages: p.journal?.pages?.trim().replace(/\s+/g, "") || undefined, doi, pmid,
    abstract: p.abstract ? stripMarkup(p.abstract) : undefined, citedBy: p.citationCount ?? undefined, referencesCount: p.referenceCount ?? undefined,
    landingUrl: doi ? `https://doi.org/${doi}` : `https://www.semanticscholar.org/paper/${p.paperId}`,
    openAccess: pdf ? { isOa: true, status: "pdf", url: pdf } : p.isOpenAccess === false ? { isOa: false } : undefined,
    s2Id: p.paperId,
  };
}

export function parseSearch(json: { total?: number; data?: S2Paper[] }): { total: number; works: Work[] } {
  const works = (json.data ?? []).map(parsePaper).filter((w): w is Work => w !== null);
  return { total: json.total ?? works.length, works };
}
