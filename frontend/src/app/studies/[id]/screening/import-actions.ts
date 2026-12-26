"use server";

import { revalidatePath } from "next/cache";
import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";
import { existingForDedupe } from "@/lib/refs/existing";
import { cleanCollectionName } from "@/lib/refs/validate";
import type { RefRow } from "@/lib/refs/convert";
import { compactRef, type CompactRef } from "@/lib/review/file-import";
import { SCREEN_DETAIL_COLUMNS, SCREEN_DETAIL_MAX, screenDetail, type ScreenDetail } from "@/lib/review/screen-ref";
import { cleanTrialQuery, fetchTrials, trialQueryText, trialSearchWebUrl, type TrialQuery } from "@/lib/review/trial-register";
import type { FileItem } from "@/lib/refs/parse-file";
import { logSearch, type SearchInput } from "./actions";

// Records for Screening's list, and importing a database export straight into Screening: the file's records go into a new
// collection in the review set, its search is logged and its duplicates are added to "Duplicates removed", so the PRISMA numbers
// add up without typing them. Row level security decides what each person may read and write.

/** The details of the records on screen. Records not in the project are left out. */
export async function screeningRecords(studyId: string, ids: string[]): Promise<{ ok: true; records: Record<string, ScreenDetail> } | { ok: false; error: string }> {
  if (!isUuid(studyId) || !Array.isArray(ids) || ids.length > SCREEN_DETAIL_MAX || !ids.every(isUuid)) return { ok: false, error: "Invalid request." };
  if (!ids.length) return { ok: true, records: {} };
  const a = await requireProject(studyId, "read");
  if (!a.ok) return { ok: false, error: a.error };
  const { data, error } = await a.supabase.from("study_references").select(SCREEN_DETAIL_COLUMNS).eq("study_id", studyId).in("id", ids);
  if (error) return { ok: false, error: "Could not load these records. Reload the page." };
  return { ok: true, records: Object.fromEntries(((data ?? []) as (RefRow & { id: string })[]).map((r) => [r.id, screenDetail(r)])) };
}

/**
 * The review set as duplicate checks need it: the records in the collections Screening screens, or every reference when it screens
 * all of them. A file's records are checked against these and against each other in the browser, before anything is saved.
 */
export async function reviewSetForDedupe(studyId: string): Promise<{ ok: true; refs: CompactRef[] } | { ok: false; error: string }> {
  if (!isUuid(studyId)) return { ok: false, error: "Invalid request." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  const [existing, cols] = await Promise.all([
    existingForDedupe(a.supabase, studyId),
    a.supabase.from("reference_collections").select("id").eq("study_id", studyId).eq("in_review", true),
  ]);
  if (existing.error || cols.error) return { ok: false, error: "Could not read the review's records. Try again." };
  const chosen = new Set(((cols.data ?? []) as { id: string }[]).map((c) => c.id));
  const refs = existing.refs.filter((_, i) => !chosen.size || (existing.collectionIds[i] !== null && chosen.has(existing.collectionIds[i]!)));
  return { ok: true, refs: refs.map(compactRef) };
}

/**
 * Makes the collection an import goes into, named after the database and date. It joins the review set: when Screening screens
 * chosen collections it is ticked with them, and when Screening screens every reference it is in already.
 */
export async function startFileImport(studyId: string, name: string): Promise<{ ok: true; collectionId: string; collectionName: string } | { ok: false; error: string }> {
  if (!isUuid(studyId)) return { ok: false, error: "Invalid request." };
  const base = cleanCollectionName(name);
  if (!base) return { ok: false, error: "Name the database (1 to 80 characters)." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  const { data: chosen, error: setError } = await a.supabase.from("reference_collections").select("id").eq("study_id", studyId).eq("in_review", true).limit(1);
  if (setError) return { ok: false, error: "Could not read which collections Screening screens. Try again." };
  const inReview = (chosen ?? []).length > 0;
  for (let n = 1; n <= 9; n++) {
    const suffix = n === 1 ? "" : ` (${n})`;
    const collectionName = base.slice(0, 80 - suffix.length).trimEnd() + suffix;
    const { data, error } = await a.supabase.from("reference_collections").insert({ study_id: studyId, name: collectionName, in_review: inReview }).select("id").single();
    if (!error && data) return { ok: true, collectionId: (data as { id: string }).id, collectionName };
    if (!/duplicate|unique/i.test(error?.message ?? "")) return { ok: false, error: "Could not create the collection. Try again." };
  }
  return { ok: false, error: "A collection with that name already exists. Rename it on the References tab and try again." };
}

/**
 * Once every record is saved: logs the search with the file's records as records identified, and adds the duplicates (and records
 * with no title, which could not be saved) to the removals before screening.
 */
export async function finishFileImport(studyId: string, search: SearchInput, removed: { duplicates: number; other: number }): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  if (!isUuid(studyId)) return { ok: false, error: "Invalid request." };
  const ok = (n: unknown) => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 1_000_000;
  if (!ok(removed?.duplicates) || !ok(removed?.other)) return { ok: false, error: "Invalid request." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  const logged = await logSearch(studyId, search);
  if (!logged.ok) return logged;
  if (removed.duplicates || removed.other) {
    const { data: settings, error: readError } = await a.supabase.from("study_review_settings").select("duplicates_removed, other_removed").eq("study_id", studyId).maybeSingle();
    const { error } = readError ? { error: readError } : await a.supabase.from("study_review_settings").upsert({
      study_id: studyId,
      duplicates_removed: ((settings?.duplicates_removed as number | undefined) ?? 0) + removed.duplicates,
      other_removed: ((settings?.other_removed as number | undefined) ?? 0) + removed.other,
      updated_by: a.userId, updated_at: new Date().toISOString(),
    }, { onConflict: "study_id" });
    if (error) return { ok: false, error: "The search is logged, but the duplicates removed could not be added. Enter them on the PRISMA tab." };
  }
  revalidatePath(`/studies/${studyId}/references`);
  revalidatePath(`/studies/${studyId}/screening`);
  return { ok: true, id: logged.id };
}

/** Undoes an import that stopped part way: its records and its collection go, so the file can be imported again from the start. */
export async function abandonFileImport(studyId: string, collectionId: string): Promise<{ ok: boolean }> {
  if (!isUuid(studyId) || !isUuid(collectionId)) return { ok: false };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false };
  const refs = await a.supabase.from("study_references").delete().eq("study_id", studyId).eq("collection_id", collectionId);
  if (refs.error) return { ok: false };
  const col = await a.supabase.from("reference_collections").delete().eq("study_id", studyId).eq("id", collectionId);
  return { ok: !col.error };
}

/**
 * Searches ClinicalTrials.gov from the server and returns every registered study the search finds, with the search written out
 * for the log and the same search on the register's website. Nothing is saved until the researcher imports the results.
 */
export async function searchTrialRegister(studyId: string, query: Partial<TrialQuery>): Promise<{ ok: true; items: FileItem[]; total: number; skipped: number; queryText: string; webUrl: string } | { ok: false; error: string }> {
  if (!isUuid(studyId)) return { ok: false, error: "Invalid request." };
  const q = cleanTrialQuery(query);
  if (!q) return { ok: false, error: "Enter a condition, an intervention or other terms." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  const r = await fetchTrials(q);
  if (!r.ok) return r;
  return { ...r, queryText: trialQueryText(q), webUrl: trialSearchWebUrl(q) };
}
