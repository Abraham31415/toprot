import { normTitle } from "../refs/dedupe";
import { normalizeDoi } from "../refs/model";
import { DEFAULT_ALL, OPENALEX_ID, RANKED_ONLY, SOURCE_INFO, type LitSource, type SearchResult, type SearchSource, type Work } from "./types";

// The Literature Explorer's search state, kept in the address bar so a reload, Back, or a phone reopening a discarded tab
// brings the same search back, and the rules for recognising one paper across sources.

export type Chase = { mode: "citing" | "referencedBy"; id: string; title: string };
export type Form = { country: string; excludeRetracted: boolean; advanced: boolean; query: string; keywords: string; title: string; author: string; journal: string; doi: string; yearFrom: string; yearTo: string; openAccess: boolean; articleType: string; studyType: string; sort: string; /** Databases ticked for a combined search, comma separated; empty means the default set. */ dbs: string };
export const EMPTY: Form = { country: "", excludeRetracted: false, advanced: false, query: "", keywords: "", title: "", author: "", journal: "", doi: "", yearFrom: "", yearTo: "", openAccess: false, articleType: "", studyType: "", sort: "relevance", dbs: "" };

/** Everything that defines a search, so it can be written to the address bar and read back after a reload or Back. */
export type Snapshot = { source: SearchSource; form: Form; chase: Chase | null };
const TEXT_KEYS = ["keywords", "title", "author", "journal", "doi", "query", "yearFrom", "yearTo", "articleType", "studyType", "country", "dbs"] as const;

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
  if (snap.form.excludeRetracted) q.set("excludeRetracted", "1");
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
    const v = (q.get(k) ?? "").slice(0, k === "query" ? 4000 : 200);
    form[k] = k === "yearFrom" || k === "yearTo" ? v.replace(/\D/g, "").slice(0, 4) : k === "dbs" ? (v ? chosenDbs(v).join(",") : "") : v;
  }
  form.advanced = source === "pubmed" && q.get("advanced") === "1";
  form.openAccess = q.get("openAccess") === "1";
  form.excludeRetracted = q.get("excludeRetracted") === "1";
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
  const q = (form.keywords.trim() || form.title.trim()).slice(0, 200);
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

/**
 * The searches to write to a project's search log: one per database that answered, as a PRISMA flow diagram reports them.
 * A database in RANKED_ONLY is logged without a count, with a note saying so, rather than with its meaningless total.
 */
export function logEntries(result: Pick<SearchResult, "source" | "total" | "sentQuery" | "perSource">, typed: string, citation: boolean): { source: LitSource; name: string; query: string; total: number | null; note: string }[] {
  const outcomes = result.perSource
    ? result.perSource.filter((o) => !o.error).map((o) => ({ source: o.source, total: o.total, sentQuery: o.sentQuery }))
    : result.source === "all" ? [] : [{ source: result.source, total: result.total, sentQuery: result.sentQuery }];
  return outcomes.map((o) => {
    const ranked = RANKED_ONLY.has(o.source);
    return {
      source: o.source, name: SOURCE_INFO[o.source].name, query: o.sentQuery || typed, total: ranked ? null : o.total,
      note: [citation ? "Citation searching" : "", ranked ? RANKED_NOTE : ""].filter(Boolean).join(". "),
    };
  });
}
