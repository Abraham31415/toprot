import { normalizeDoi, type Person } from "./model";
import { normTitle, titleSimilarity } from "./dedupe";

// Finding a missing DOI or PubMed ID for a saved reference (plan PR 33). Nothing is changed here: the researcher sees each proposal
// with the reason it was matched, and only the ones they tick are saved, into empty fields only.

export type IdRow = { id: string; title: string; year: number | null; authors: Person[]; doi: string | null; pmid: string | null };
export type Found = { title: string; year?: number; authors: Person[]; doi?: string; pmid?: string };
export type Proposal = { refId: string; title: string; doi?: string; pmid?: string; basis: "identifier" | "title" };

const familyOf = (p: Person | undefined) => normTitle(p?.family ?? p?.literal ?? "");

/**
 * Whether a record found by title search is the same work: nearly the same title, the same year (or one apart, for online-first
 * papers), and the same first author's family name when both list one. A near-miss is never proposed.
 */
export function sameWork(r: IdRow, w: Found): boolean {
  if (!r.title || !w.title || titleSimilarity(r.title, w.title) < 0.93) return false;
  if (r.year && w.year && Math.abs(r.year - w.year) > 1) return false;
  if (!r.year || !w.year) return false;
  const a = familyOf(r.authors[0]), b = familyOf(w.authors[0]);
  if (a && b && a !== b) return false;
  return true;
}

/** What a found record would add to the reference: only the identifiers it is missing, and only well-formed ones. */
export function proposalFor(r: IdRow, w: Found, basis: Proposal["basis"]): Proposal | null {
  const doi = !r.doi ? normalizeDoi(w.doi) : undefined;
  const pmid = !r.pmid && w.pmid && /^\d{1,9}$/.test(w.pmid) ? w.pmid : undefined;
  if (!doi && !pmid) return null;
  return { refId: r.id, title: r.title, ...(doi ? { doi } : {}), ...(pmid ? { pmid } : {}), basis };
}

/** Cleans proposals sent back from the browser before they are saved. */
export function cleanAccepted(input: unknown): { refId: string; doi?: string; pmid?: string }[] {
  if (!Array.isArray(input)) return [];
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return input.slice(0, 200).flatMap((x) => {
    const o = (x ?? {}) as Record<string, unknown>;
    if (typeof o.refId !== "string" || !UUID.test(o.refId)) return [];
    const doi = typeof o.doi === "string" ? normalizeDoi(o.doi) : undefined;
    const pmid = typeof o.pmid === "string" && /^\d{1,9}$/.test(o.pmid) ? o.pmid : undefined;
    return doi || pmid ? [{ refId: o.refId, ...(doi ? { doi } : {}), ...(pmid ? { pmid } : {}) }] : [];
  });
}
