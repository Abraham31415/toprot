import { normTitle } from "../refs/dedupe";
import { normalizeDoi } from "../refs/model";
import { OPENALEX_ID, SOURCE_INFO, type LitSource, type Work } from "./types";

// The Literature Explorer's search state, kept in the address bar so a reload, Back, or a phone reopening a discarded tab
// brings the same search back, and the rules for recognising one paper across sources.

export type Chase = { mode: "citing" | "referencedBy"; id: string; title: string };
export type Form = { country: string; excludeRetracted: boolean; advanced: boolean; query: string; keywords: string; title: string; author: string; journal: string; doi: string; yearFrom: string; yearTo: string; openAccess: boolean; articleType: string; studyType: string; sort: string };
export const EMPTY: Form = { country: "", excludeRetracted: false, advanced: false, query: "", keywords: "", title: "", author: "", journal: "", doi: "", yearFrom: "", yearTo: "", openAccess: false, articleType: "", studyType: "", sort: "relevance" };

/** Everything that defines a search, so it can be written to the address bar and read back after a reload or Back. */
export type Snapshot = { source: LitSource; form: Form; chase: Chase | null };
const TEXT_KEYS = ["keywords", "title", "author", "journal", "doi", "query", "yearFrom", "yearTo", "articleType", "studyType", "country"] as const;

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
  const source: LitSource = src in SOURCE_INFO ? (src as LitSource) : "openalex";
  const form: Form = { ...EMPTY };
  for (const k of TEXT_KEYS) {
    const v = (q.get(k) ?? "").slice(0, k === "query" ? 4000 : 200);
    form[k] = k === "yearFrom" || k === "yearTo" ? v.replace(/\D/g, "").slice(0, 4) : v;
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

