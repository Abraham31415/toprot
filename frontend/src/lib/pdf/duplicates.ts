import { normalizeDoi } from "@/lib/refs/model";
import { normTitle, titleSimilarity } from "@/lib/refs/dedupe";

// The same paper uploaded twice as different files: a preprint and the published version, an author's copy and the publisher's, or a
// re-download. Identical files are refused at upload (same SHA-256); these are different files, so they are only flagged for the user to
// check. A matching DOI can also mean a supplement that quotes its article's DOI, which is another reason not to refuse the upload.

export type LibraryEntry = { id: string; title: string; doi: string | null };
export type SamePaper = { id: string; title: string; reason: "doi" | "title" };

/** Titles shorter than this (after normalising) are not compared: "Introduction" or "Supplementary material" say nothing. */
export const MIN_TITLE_CHARS = 25;
/** As for references (lib/refs/dedupe): titles this similar are very probably the same work. */
export const SAME_TITLE = 0.92;

/** Other entries that are probably the same paper as `doc`: the same DOI, or a near-identical title. A DOI match is listed first. */
export function samePaperAs(doc: { id?: string; title: string; doi: string | null }, others: LibraryEntry[]): SamePaper[] {
  const doi = normalizeDoi(doc.doi ?? undefined);
  const nt = normTitle(doc.title);
  const out: SamePaper[] = [];
  for (const o of others) {
    if (o.id === doc.id) continue;
    if (doi && normalizeDoi(o.doi ?? undefined) === doi) { out.push({ id: o.id, title: o.title, reason: "doi" }); continue; }
    if (nt.length >= MIN_TITLE_CHARS && normTitle(o.title).length >= MIN_TITLE_CHARS && titleSimilarity(doc.title, o.title) >= SAME_TITLE) out.push({ id: o.id, title: o.title, reason: "title" });
  }
  return out.sort((a, b) => (a.reason === b.reason ? 0 : a.reason === "doi" ? -1 : 1));
}

/** For a library list: each entry that probably duplicates another, with the first one it matches. */
export function duplicateMap(docs: LibraryEntry[]): Map<string, SamePaper> {
  const out = new Map<string, SamePaper>();
  for (const d of docs) {
    const [first] = samePaperAs(d, docs);
    if (first) out.set(d.id, first);
  }
  return out;
}
