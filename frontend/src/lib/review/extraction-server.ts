import type { SupabaseClient } from "@supabase/supabase-js";
import { cleanFields, cleanOutcomes, type ExtractionField, type ReviewOutcome } from "./extraction";

// Reading a review's extraction form on the server, with the caller's session. Not a server action: pages and actions call it.

const missingColumn = (e: { code?: string } | null) => !!e && (e.code === "42703" || e.code === "PGRST204");

/** A query narrowed to one reviewer's own copy, or to the agreed record (no reviewer); unchanged before the per-reviewer update. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const byReviewer = <Q,>(q: Q, perReviewer: boolean, reviewer: string | null): Q => { const x = q as any; return (!perReviewer ? x : reviewer ? x.eq("reviewer_id", reviewer) : x.is("reviewer_id", null)) as Q; };

export type FormState = { fields: ExtractionField[]; outcomes: ReviewOutcome[]; datasetId: string | null; dual: boolean; perReviewer: boolean };

/**
 * The saved form, its outcome list and whether two people extract each study. perReviewer is false before
 * 20270319090000_review_dual_extraction.sql, when records have no reviewer and the form no outcomes. Null when extraction is not set up.
 */
export async function formState(db: SupabaseClient, studyId: string): Promise<FormState | null> {
  let res = await db.from("review_extraction_forms").select("fields, outcomes, dataset_id").eq("study_id", studyId).maybeSingle();
  let perReviewer = true;
  if (missingColumn(res.error)) { perReviewer = false; res = await db.from("review_extraction_forms").select("fields, dataset_id").eq("study_id", studyId).maybeSingle(); }
  if (res.error) return null;
  const c = cleanFields(res.data?.fields ?? []);
  const o = cleanOutcomes((res.data as { outcomes?: unknown } | null)?.outcomes ?? []);
  const set = perReviewer ? await db.from("study_review_settings").select("dual_extraction").eq("study_id", studyId).maybeSingle() : { data: null };
  return { fields: c.ok ? c.fields : [], outcomes: o.ok ? o.outcomes : [], datasetId: (res.data?.dataset_id as string | null) ?? null, dual: !!(set.data as { dual_extraction?: boolean } | null)?.dual_extraction, perReviewer };
}
