import { normTitle } from "../refs/dedupe";
import { normalizeDoi } from "../refs/model";
import { questionTerms } from "./plain-question";
import { MAX_ADVANCED_QUERY } from "./pubmed";
import { MAX_KEYWORDS, QUESTION_MAX, questionNote } from "./question-query";
import { ARTICLE_TYPES, COUNTRY_FILTERS, DEFAULT_ALL, PUBMED_STUDY_TYPES, OPENALEX_ID, SOURCE_INFO, infoFor, isRanked, type LitSource, type SearchResult, type SearchSource, type Work } from "./types";

// The Literature Explorer's search state, kept in the address bar so a reload, Back, or a phone reopening a discarded tab
// brings the same search back, and the rules for recognising one paper across sources.

export type Chase = { mode: "citing" | "referencedBy"; id: string; title: string };
export type Form = { /** The plain-language question a "Start from a question" query was built from, saved with the search in the log. */ question: string; country: string; excludeRetracted: boolean; advanced: boolean; query: string; keywords: string; title: string; author: string; journal: string; doi: string; yearFrom: string; yearTo: string; openAccess: boolean; /** Europe PMC: also match keywords in full texts. */ fullText: boolean; articleType: string; studyType: string; sort: string; /** Databases ticked for a combined search, comma separated; empty means the default set. */ dbs: string; /** Order a combined search by the search alone, not for the project it is run from. */ ownOrder: boolean };
export const EMPTY: Form = { question: "", country: "", excludeRetracted: false, advanced: false, query: "", keywords: "", title: "", author: "", journal: "", doi: "", yearFrom: "", yearTo: "", openAccess: false, fullText: false, articleType: "", studyType: "", sort: "relevance", dbs: "", ownOrder: false };

/** Everything that defines a search, so it can be written to the address bar and read back after a reload or Back. */
export type Snapshot = { source: SearchSource; form: Form; chase: Chase | null };
const TEXT_KEYS = ["keywords", "title", "author", "journal", "doi", "query", "question", "yearFrom", "yearTo", "articleType", "studyType", "country", "dbs"] as const;
/** The longest value kept from the address for each field. */
const URL_MAX: Partial<Record<(typeof TEXT_KEYS)[number], number>> = { query: MAX_ADVANCED_QUERY, keywords: MAX_KEYWORDS, question: QUESTION_MAX };

/** The databases a combined search covers: the ticked ones, or the default set. */
export function chosenDbs(dbs: string, defaults: LitSource[] = DEFAULT_ALL): LitSource[] {
  const list = dbs.split(",").map((d) => d.trim()).filter((d): d is LitSource => d in SOURCE_INFO);
  return list.length ? [...new Set(list)] : [...defaults];
}

export function searchToUrl(snap: Snapshot, page: number, study: string): string {
  const q = new URLSearchParams();
  if (study) q.set("study", study);
  q.set("source", snap.source);
  for (const k of TEXT_KEYS) if (snap.form[k].trim()) q.set(k, snap.form[k].trim());
  if (snap.form.advanced) q.set("advanced", "1");
  if (snap.form.openAccess) q.set("openAccess", "1");
  if (snap.form.fullText) q.set("fullText", "1");
  if (snap.form.excludeRetracted) q.set("excludeRetracted", "1");
  if (snap.form.ownOrder) q.set("ownOrder", "1");
  if (snap.form.sort !== "relevance") q.set("sort", snap.form.sort);
  if (snap.chase) { q.set(snap.chase.mode, snap.chase.id); q.set("chaseTitle", snap.chase.title.slice(0, 300)); }
  if (page > 1) q.set("page", String(page));
  return q.toString();
}

export function searchFromUrl(search: string): { snap: Snapshot; page: number; study: string; hasSearch: boolean } {
  const q = new URLSearchParams(search);
  const src = q.get("source") ?? "";
  const source: SearchSource = src in SOURCE_INFO ? (src as LitSource) : "all";
  const form: Form = { ...EMPTY };
  for (const k of TEXT_KEYS) {
    const v = (q.get(k) ?? "").slice(0, URL_MAX[k] ?? 200);
    form[k] = k === "yearFrom" || k === "yearTo" ? v.replace(/\D/g, "").slice(0, 4) : k === "dbs" ? (v ? chosenDbs(v).join(",") : "") : v;
  }
  form.advanced = source === "pubmed" && q.get("advanced") === "1";
  form.openAccess = q.get("openAccess") === "1";
  form.fullText = q.get("fullText") === "1";
  form.excludeRetracted = q.get("excludeRetracted") === "1";
  form.ownOrder = q.get("ownOrder") === "1";
  const sort = q.get("sort");
  form.sort = sort === "cited" || sort === "newest" ? sort : "relevance";
  const citing = q.get("citing"), referencedBy = q.get("referencedBy");
  const chaseId = citing ?? referencedBy;
  const chase: Chase | null = source === "openalex" && chaseId && OPENALEX_ID.test(chaseId)
    ? { mode: citing ? "citing" : "referencedBy", id: chaseId, title: (q.get("chaseTitle") ?? chaseId).slice(0, 300) } : null;
  const page = Math.min(400, Math.max(1, parseInt(q.get("page") ?? "1", 10) || 1));
  const study = q.get("study") ?? "";
  const words = form.advanced ? [form.query] : [form.keywords, form.title, form.author, form.journal, form.doi];
  return { snap: { source, form, chase }, page, study, hasSearch: !!chase || words.some((w) => w.trim()) };
}

/** The same paper, whichever source it came from: a shared DOI, PubMed ID or OpenAlex ID, or the same title within a year. */
export function sameWork(a: Work, b: Work): boolean {
  const da = normalizeDoi(a.doi), db = normalizeDoi(b.doi);
  if (da && db) return da === db;
  if (a.pmid && b.pmid) return a.pmid === b.pmid;
  if (a.openalexId && b.openalexId) return a.openalexId === b.openalexId;
  const ta = normTitle(a.title), tb = normTitle(b.title);
  return !!ta && ta === tb && (a.year == null || b.year == null || Math.abs(a.year - b.year) <= 1);
}

/** Identifiers and the normalised title with its year of a reference already in the project. */
export type ProjectHave = { doi: string | null; pmid: string | null; t: string; y: number | null };

/** Whether a result is already one of the project's references. */
export function inProject(w: Work, have: ProjectHave[]): boolean {
  const doi = normalizeDoi(w.doi), t = normTitle(w.title);
  return have.some((h) => (doi && h.doi === doi) || (w.pmid && h.pmid === w.pmid) || (!!t && h.t === t && (h.y == null || w.year == null || Math.abs(h.y - w.year) <= 1)));
}


/** How far a source lets a search be paged, in pages of this size. */
function pageCap(source: SearchSource, pageSize: number): number {
  const records = source === "europepmc" ? 25 * pageSize : source === "semanticscholar" ? 1000 : 10000;
  return Math.max(1, Math.min(400, Math.floor(records / pageSize)));
}

/** Pages that can be shown for a result: for a combined search, as many as the deepest database still has. */
export function pageCount(r: { source: SearchSource; total: number; pageSize: number; perSource?: { source: LitSource; total: number; error?: string }[] }): number {
  if (r.perSource) return Math.max(1, ...r.perSource.filter((o) => !o.error).map((o) => Math.min(Math.ceil(o.total / r.pageSize), pageCap(o.source, r.pageSize))));
  return Math.max(1, Math.min(Math.ceil(r.total / r.pageSize), pageCap(r.source, r.pageSize)));
}

/**
 * The same keywords on databases ToProt cannot search directly: Global Index Medicus, its African Index Medicus part, and
 * African Journals Online. They open on those websites. AJOL returns papers with any of the words unless they are joined
 * with AND, so plain words are joined with AND to match the other searches.
 */
export function externalSearches(form: Form): { name: string; url: string }[] {
  const q = (questionTerms(form.keywords) ?? (form.keywords.trim() || form.title.trim())).slice(0, MAX_KEYWORDS);
  if (!q) return [];
  const gim = (db?: string) => `https://pesquisa.bvsalud.org/gim/?${new URLSearchParams({ lang: "en", q, index: "tw", ...(db ? { "filter[db][]": db } : {}) }).toString()}`;
  const ajolQuery = /\b(AND|OR|NOT)\b|["()+-]/.test(q) ? q : q.split(/\s+/).join(" AND ");
  return [
    { name: "Global Index Medicus", url: gim() },
    { name: "African Index Medicus", url: gim("AIM") },
    { name: "AJOL", url: `https://www.ajol.info/index.php/index/search?${new URLSearchParams({ query: ajolQuery }).toString()}` },
  ];
}

/**
 * The type labels shown on a result: the source's own type and up to three publication types, each once. PubMed and
 * Europe PMC give their first publication type as the record's type too, so it would otherwise show twice.
 */
export function typeLabels(w: Pick<Work, "sourceType" | "publicationTypes">): string[] {
  const seen = new Set<string>();
  return [w.sourceType, ...(w.publicationTypes ?? []).slice(0, 3)].filter((t): t is string => {
    const k = t?.trim().toLowerCase();
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** The note logged with a search on a database that does not report a usable count. */
export const RANKED_NOTE = "Ranked by relevance; this database does not report how many records match. Enter the records taken from it under Records identified.";

/** The note logged for a database whose search was sent to Screening. */
export function sentNote(o: { ranked: boolean; sent: number; total: number }, collection: string): string {
  const where = `Sent to Screening as the collection "${collection}".`;
  if (o.ranked) return `Ranked by relevance; this database does not report how many records match. The top ${o.sent.toLocaleString("en-GB")} by relevance were sent, and that number is recorded as records identified. ${where}`;
  if (o.sent < o.total) return `${o.sent.toLocaleString("en-GB")} of the ${o.total.toLocaleString("en-GB")} records it reported could be fetched; that number is recorded as records identified. ${where}`;
  return where;
}

/**
 * The searches to write to a project's search log: one per database that answered, as a PRISMA flow diagram reports them.
 * A ranked list (isRanked) is logged without a count, with a note saying so, rather than with its meaningless total.
 * When the search is being sent to Screening (`send`), the records identified are the records taken from each database,
 * and the note says which collection they went to.
 */
/**
 * The form a citation search starts from. The words and limits of the search that found the paper would also have to match each
 * citing or cited paper, which usually leaves nothing, so they are cleared; only the choice to leave out retracted papers is kept.
 * The researcher can narrow the list afterwards.
 */
export function chaseForm(f: Form): Form {
  return { ...EMPTY, excludeRetracted: f.excludeRetracted };
}

/** Citation searching is an "other method" in PRISMA 2020, so a citation search is logged as one, not as a database search. */
export const searchKind = (citation: boolean): "database" | "other" => (citation ? "other" : "database");

/** A log note with the question the query was built from added at the end, when there was one. */
function withOrigin(note: string, origin?: { question: string; edited: boolean | null }): string {
  const extra = origin?.question ? questionNote(origin.question, origin.edited === true) : "";
  if (!extra) return note;
  return note ? `${/[.!?]$/.test(note) ? note : `${note}.`} ${extra}` : extra;
}

export function logEntries(
  result: Pick<SearchResult, "source" | "total" | "sentQuery" | "perSource" | "ranked">, typed: string, citation: boolean,
  send?: { counts: Partial<Record<LitSource, number>>; collection: string },
  /** The question the query was built from, and whether the researcher changed the drafted query before running it. */
  origin?: { question: string; edited: boolean | null },
): { source: LitSource; name: string; kind: "database" | "other"; query: string; total: number | null; identified: number | null; note: string }[] {
  const outcomes = result.perSource
    ? result.perSource.filter((o) => !o.error).map((o) => ({ source: o.source, total: o.total, sentQuery: o.sentQuery, ranked: o.ranked }))
    : result.source === "all" ? [] : [{ source: result.source, total: result.total, sentQuery: result.sentQuery, ranked: result.ranked }];
  return outcomes.map((o) => {
    const ranked = isRanked(o);
    const sent = send ? send.counts[o.source] ?? 0 : null;
    return {
      source: o.source, name: SOURCE_INFO[o.source].name, kind: searchKind(citation), query: o.sentQuery || typed, total: ranked ? null : o.total,
      identified: sent ?? (ranked ? null : o.total),
      note: withOrigin([citation ? "Citation searching" : "", send ? sentNote({ ranked, sent: sent ?? 0, total: o.total }, send.collection) : ranked ? RANKED_NOTE : ""].filter(Boolean).join(". "), origin),
    };
  });
}

/**
 * The search route's query for a search, at a page and page size. With `only`, one database of a combined search, given
 * the fields a combined search passes to each database (searchAll leaves out the ones a database cannot use).
 */
export function apiQuery(snap: Snapshot, page: number, pageSize: number, defaults: LitSource[], only?: LitSource): URLSearchParams {
  const { form: f, source: src, chase: ch } = snap;
  const filters = infoFor(src).filters;
  const q = new URLSearchParams({ source: only ?? src, page: String(page), pageSize: String(pageSize), sort: f.sort });
  if (src === "all" && !only) q.set("dbs", chosenDbs(f.dbs, defaults).join(","));
  const advanced = src === "pubmed" && f.advanced;
  if (advanced) { if (f.query.trim()) q.set("query", f.query.trim()); }
  else for (const k of ["keywords", "title", "author", "journal", "doi"] as const) if (f[k].trim()) q.set(k, f[k].trim());
  for (const k of ["yearFrom", "yearTo"] as const) if (f[k].trim()) q.set(k, f[k].trim());
  if (f.openAccess && filters.openAccess) q.set("openAccess", "1");
  if (f.fullText && (src === "all" || src === "europepmc") && (!only || only === "europepmc")) q.set("fullText", "1");
  if (src === "all") return q;
  if (f.articleType && filters.articleType) q.set("articleType", f.articleType);
  if (f.studyType && filters.studyType) q.set("studyType", f.studyType);
  if (src === "openalex") {
    if (ch) q.set(ch.mode, ch.id);
    const country = COUNTRY_FILTERS.find(([v]) => v === f.country);
    if (country) q.set("countries", country[2].join(","));
    if (f.excludeRetracted) q.set("excludeRetracted", "1");
  }
  return q;
}

/** The limits of a search, as written to the search log. */
export function limitsText({ source, form, chase }: Snapshot): string {
  const filters = infoFor(source).filters;
  const types: readonly (readonly [string, string])[] = source === "pubmed" ? PUBMED_STUDY_TYPES : source === "openalex" ? ARTICLE_TYPES.openalex : source === "crossref" ? ARTICLE_TYPES.crossref : [];
  const typeLabel = types.find(([v]) => v === (source === "pubmed" ? form.studyType : form.articleType))?.[1];
  return [
    form.yearFrom || form.yearTo ? `Years ${form.yearFrom || "any"} to ${form.yearTo || "any"}` : "",
    form.openAccess && filters.openAccess ? "Open access only" : "",
    typeLabel && (filters.articleType || filters.studyType) ? `Type: ${typeLabel}` : "",
    source === "openalex" && form.country ? `Author country: ${COUNTRY_FILTERS.find(([v]) => v === form.country)?.[1]}` : "",
    source === "openalex" && form.excludeRetracted ? "Retracted papers left out" : "",
    chase && source === "openalex" ? `${chase.mode === "citing" ? "Papers citing" : "References of"}: ${chase.title}` : "",
  ].filter(Boolean).join("; ");
}

/** What was typed into a search, for the log when the database does not report the query it ran. */
export const typedText = ({ source, form }: Snapshot): string =>
  source === "pubmed" && form.advanced ? form.query.trim() : [form.keywords, form.title, form.author, form.journal, form.doi].filter((x) => x.trim()).join("; ");
