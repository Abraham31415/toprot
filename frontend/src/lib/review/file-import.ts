import { findDuplicates } from "@/lib/refs/dedupe";
import type { FileItem } from "@/lib/refs/parse-file";
import type { Ref } from "@/lib/refs/model";

// Importing a database export into Screening. The whole file is checked at once, against itself and against the records already
// in the review set, so the duplicates count for the PRISMA diagram is exact. Pure, for tests.

/** What a duplicate check needs of a record already in the review set: title, year, DOI, PMID and first author's family name. */
export type CompactRef = [title: string, year: number | null, doi: string | null, pmid: string | null, family: string];

export function compactRef(r: Ref): CompactRef {
  const a = r.authors[0];
  return [r.title, r.year ?? null, r.doi ?? null, r.pmid ?? null, a?.family ?? a?.literal ?? ""];
}

export function expandRef(c: CompactRef): Ref {
  return { type: "article-journal", title: c[0], authors: c[4] ? [{ family: c[4] }] : [], ...(c[1] != null ? { year: c[1] } : {}), ...(c[2] ? { doi: c[2] } : {}), ...(c[3] ? { pmid: c[3] } : {}) };
}

export type ImportPlan = {
  /** The records to save, in the file's order. */
  unique: FileItem[];
  /** Records that repeat one already in the review set or one earlier in the file. */
  duplicates: number;
  /** Records with no title, which cannot be saved or screened. */
  noTitle: number;
};

/**
 * Which of a file's records to save. In each group of duplicates the record already in the review set is kept (so every file
 * record in the group is a duplicate); a group of file records only keeps its first. Records identified = unique + duplicates +
 * no title, so the diagram adds up.
 */
export function planFileImport(existing: CompactRef[], items: FileItem[]): ImportPlan {
  const titled = items.filter((it) => (it.ref.title ?? "").trim());
  const noTitle = items.length - titled.length;
  const pool = existing.map(expandRef);
  const dup = new Set<number>();
  for (const g of findDuplicates([...pool, ...titled.map((t) => t.ref)])) {
    const keep = g.indexes[0];
    for (const i of g.indexes) if (i >= pool.length && i !== keep) dup.add(i - pool.length);
  }
  return { unique: titled.filter((_, i) => !dup.has(i)), duplicates: dup.size, noTitle };
}

/** The collection's name: the database and the date searched, such as "Embase 2026-12-20". */
export function importCollectionName(source: string, date: string): string {
  return `${source.replace(/\s+/g, " ").trim()} ${date}`.trim().slice(0, 80);
}
