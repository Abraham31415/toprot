"use server";

import { revalidatePath } from "next/cache";
import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";
import type { FullText, TitleAbstract } from "@/lib/review/prisma";

// Search log, screening decisions and review settings. Row level security (members read; owners and editors write) decides what
// is allowed; these actions check the project role first so the message is clear, and validate everything the browser sends.

type Out = { ok: true } | { ok: false; error: string };
const KINDS = ["database", "register", "other"] as const;
type Kind = (typeof KINDS)[number];

export type SearchInput = {
  source: string; kind?: Kind; query: string; filters?: string; searchedOn?: string; resultsCount?: number | null; recordsIdentified?: number | null; note?: string;
};

const oneLine = (s: unknown, max: number) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const count = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 1_000_000_000 ? v : null);
const isDate = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

function cleanSearch(i: SearchInput): { ok: true; row: Record<string, unknown> } | { ok: false; error: string } {
  const source = oneLine(i.source, 80);
  const query = String(i.query ?? "").trim().slice(0, 4000);
  if (!source) return { ok: false, error: "Name the database or source." };
  if (!query) return { ok: false, error: "Enter the search exactly as it was run." };
  const kind: Kind = KINDS.includes(i.kind as Kind) ? (i.kind as Kind) : "database";
  return {
    ok: true,
    row: {
      source, kind, query, filters: oneLine(i.filters, 1000), searched_on: isDate(i.searchedOn) ? i.searchedOn : new Date().toISOString().slice(0, 10),
      results_count: count(i.resultsCount), records_identified: count(i.recordsIdentified), note: String(i.note ?? "").trim().slice(0, 1000),
    },
  };
}

export async function logSearch(studyId: string, input: SearchInput): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  if (!isUuid(studyId)) return { ok: false, error: "Choose a project." };
  const c = cleanSearch(input);
  if (!c.ok) return c;
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  const { data, error } = await a.supabase.from("study_searches").insert({ study_id: studyId, ...c.row, created_by: a.userId }).select("id").single();
  if (error || !data) return { ok: false, error: "Could not log the search. Try again." };
  revalidatePath(`/studies/${studyId}/screening`);
  return { ok: true, id: data.id as string };
}

export async function updateSearch(studyId: string, searchId: string, input: SearchInput): Promise<Out> {
  if (!isUuid(studyId) || !isUuid(searchId)) return { ok: false, error: "Invalid request." };
  const c = cleanSearch(input);
  if (!c.ok) return c;
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  const { error } = await a.supabase.from("study_searches").update(c.row).eq("id", searchId).eq("study_id", studyId);
  if (error) return { ok: false, error: "Could not save the search. Try again." };
  revalidatePath(`/studies/${studyId}/screening`);
  return { ok: true };
}

export async function deleteSearch(studyId: string, searchId: string): Promise<Out> {
  if (!isUuid(studyId) || !isUuid(searchId)) return { ok: false, error: "Invalid request." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  const { error } = await a.supabase.from("study_searches").delete().eq("id", searchId).eq("study_id", studyId);
  if (error) return { ok: false, error: "Could not delete the search. Try again." };
  revalidatePath(`/studies/${studyId}/screening`);
  return { ok: true };
}

export type Decision = { titleAbstract: TitleAbstract | null; fullText: FullText | null; reason: string };

/**
 * Saves one record's screening decision. Changing the title and abstract decision away from include clears the full-text
 * decision, because a record only reaches full text after being included.
 */
export async function setScreening(studyId: string, referenceId: string, d: Decision): Promise<{ ok: true; decision: Decision } | { ok: false; error: string }> {
  if (!isUuid(studyId) || !isUuid(referenceId)) return { ok: false, error: "Invalid request." };
  const ta = d.titleAbstract === null || ["include", "exclude", "maybe"].includes(d.titleAbstract) ? d.titleAbstract : undefined;
  const ft = d.fullText === null || ["include", "exclude", "not_retrieved"].includes(d.fullText) ? d.fullText : undefined;
  if (ta === undefined || ft === undefined) return { ok: false, error: "Unknown decision." };
  const fullText = ta === "include" ? ft : null;
  const reason = fullText === "exclude" ? oneLine(d.reason, 300) : "";
  if (fullText === "exclude" && !reason) return { ok: false, error: "Give the reason for excluding this report at full text." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  const decision: Decision = { titleAbstract: ta, fullText, reason };
  const { error } = ta === null && fullText === null
    ? await a.supabase.from("reference_screening").delete().eq("study_id", studyId).eq("reference_id", referenceId)
    : await a.supabase.from("reference_screening").upsert(
        { study_id: studyId, reference_id: referenceId, title_abstract: ta, full_text: fullText, exclusion_reason: reason, updated_by: a.userId, updated_at: new Date().toISOString() },
        { onConflict: "study_id,reference_id" },
      );
  if (error) return { ok: false, error: "Could not save the decision. Try again." };
  return { ok: true, decision };
}

export async function saveReviewSettings(studyId: string, s: { duplicates: number; automation: number; other: number }): Promise<Out> {
  if (!isUuid(studyId)) return { ok: false, error: "Invalid request." };
  const nums = [s.duplicates, s.automation, s.other].map(count);
  if (nums.some((x) => x === null)) return { ok: false, error: "Removal counts must be whole numbers of 0 or more." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  const { error } = await a.supabase.from("study_review_settings").upsert(
    { study_id: studyId, duplicates_removed: nums[0], automation_removed: nums[1], other_removed: nums[2], updated_by: a.userId, updated_at: new Date().toISOString() },
    { onConflict: "study_id" },
  );
  if (error) return { ok: false, error: "Could not save. Try again." };
  revalidatePath(`/studies/${studyId}/screening`);
  return { ok: true };
}

/** Sets which collections the review screens: exactly these, or all of the project's references when the list is empty. */
export async function saveReviewCollections(studyId: string, collectionIds: string[]): Promise<Out> {
  if (!isUuid(studyId) || !Array.isArray(collectionIds) || collectionIds.length > 500 || !collectionIds.every(isUuid)) return { ok: false, error: "Invalid request." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  const { error } = await a.supabase.rpc("set_review_collections", { p_study: studyId, p_collections: [...new Set(collectionIds)] });
  if (error) return { ok: false, error: error.message.includes("collection_not_in_project") ? "That collection is not in this project." : "Could not save. Try again." };
  revalidatePath(`/studies/${studyId}/screening`);
  return { ok: true };
}
