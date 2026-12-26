import { allRows } from "@/lib/supabase/all-rows";
import { rowToRef, type RefRow } from "./convert";
import type { Ref } from "./model";

// What duplicate checks need from a project's references: only the fields findDuplicates reads, read page by page so a review of
// tens of thousands of records is checked against all of them (a plain select stops at 1,000 rows).

export const DEDUPE_COLUMNS = "id, doi, pmid, title, year, authors, author_details, display_order, collection_id";

export type ExistingRefs = { refs: Ref[]; ids: string[]; collectionIds: (string | null)[]; nextOrder: number; error: string | null };

type Row = Pick<RefRow, "doi" | "pmid" | "title" | "year" | "authors" | "author_details"> & { id: string; display_order: number | null; collection_id: string | null };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = { from: (table: string) => any };

/** The project's references in display order, as far as duplicate checks need them, and the next free display order. */
export async function existingForDedupe(db: Db, studyId: string): Promise<ExistingRefs> {
  const { data, error } = await allRows<Row>((from, to) =>
    db.from("study_references").select(DEDUPE_COLUMNS).eq("study_id", studyId).order("display_order").order("id").range(from, to));
  if (error) return { refs: [], ids: [], collectionIds: [], nextOrder: 0, error: (error as { message?: string }).message ?? "Could not read the project's references." };
  return {
    refs: data.map((r) => rowToRef(r as unknown as RefRow)),
    ids: data.map((r) => r.id),
    collectionIds: data.map((r) => r.collection_id ?? null),
    nextOrder: data.reduce((m, r) => Math.max(m, r.display_order ?? 0), -1) + 1,
    error: null,
  };
}

/** The next free display order, without reading every reference. */
export async function nextDisplayOrder(db: Db, studyId: string): Promise<{ order: number; error: string | null }> {
  const { data, error } = await db.from("study_references").select("display_order").eq("study_id", studyId).order("display_order", { ascending: false }).limit(1);
  if (error) return { order: 0, error: error.message ?? "Could not read the project's references." };
  const top = (data ?? [])[0] as { display_order: number | null } | undefined;
  return { order: (top?.display_order ?? -1) + 1, error: null };
}
