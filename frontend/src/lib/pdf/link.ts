import { normalizeDoi } from "@/lib/refs/model";

// Linking a PDF to the study reference it is a copy of, by DOI. Only an exact DOI match links automatically: a title can be shared by a
// preprint, a correction or an unrelated paper, so those are left for the user to link by hand.

export type RefMatch = { id: string; studyId: string; studyTitle: string; title: string; doi: string | null };

/** Escapes the LIKE wildcards. DOIs can contain "_" (and in principle "%"), which would otherwise match other characters. */
export function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/**
 * Picks the reference to link a PDF to. Candidates are the user's references whose DOI matched loosely in the database; only those with the
 * same normalised DOI count. A match in `preferStudy` (the study the PDF was uploaded from) wins; otherwise there must be exactly one.
 * `ambiguous` is how many references matched when none could be chosen (the same paper is in several studies).
 */
export function chooseReference(doi: string | null | undefined, candidates: RefMatch[], preferStudy?: string | null): { pick: RefMatch | null; ambiguous: number } {
  const d = normalizeDoi(doi);
  if (!d) return { pick: null, ambiguous: 0 };
  const same = candidates.filter((c) => normalizeDoi(c.doi) === d);
  const preferred = preferStudy ? same.filter((c) => c.studyId === preferStudy) : [];
  if (preferred.length) return { pick: preferred[0], ambiguous: 0 };
  if (same.length === 1) return { pick: same[0], ambiguous: 0 };
  return { pick: null, ambiguous: same.length };
}

/** What happened to the study link when a PDF was added or its DOI changed. */
export type AutoLink = { studyTitle: string; referenceTitle: string } | { ambiguous: number };

/** The sentence shown to the user about an automatic link. */
export function linkNote(l: AutoLink | null | undefined): string | undefined {
  if (!l) return undefined;
  if ("studyTitle" in l) return `Linked to the reference "${l.referenceTitle}" in ${l.studyTitle}, which has the same DOI.`;
  return `Its DOI matches references in ${l.ambiguous} of your studies, so it was not linked automatically; link it from the PDF's page.`;
}
