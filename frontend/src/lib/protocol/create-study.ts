import type { SupabaseClient } from "@supabase/supabase-js";
import { MILESTONE_TYPES } from "@/lib/protocol/milestones";

export type CreateStudyResult = { id: string; error?: undefined } | { id?: undefined; error: string };

/** Creates a project with its first protocol version and its milestones, as the signed-in owner (row level security applies). */
export async function createStudyRecord(supabase: SupabaseClient, ownerId: string, rawTitle: string): Promise<CreateStudyResult> {
  const title = rawTitle.trim();
  if (!title) return { error: "Study title is required." };

  const { data: study, error: studyError } = await supabase.from("studies").insert({ owner_id: ownerId, title }).select("id").single();
  if (studyError?.message?.includes("plan_project_limit")) {
    return { error: `You have reached the project limit for your plan${studyError.details ? ` (${studyError.details})` : ""}. Delete a project you no longer need, or open Billing to see the plans.` };
  }
  if (studyError || !study) return { error: studyError?.message ?? "Could not create study." };

  const { error: versionError } = await supabase.from("protocol_versions").insert({ study_id: study.id, version_number: 1, status: "draft", study_title: title });
  if (versionError) return { error: versionError.message };

  const { error: milestonesError } = await supabase.from("milestones").insert(MILESTONE_TYPES.map((milestone_type) => ({ study_id: study.id, milestone_type })));
  if (milestonesError) return { error: milestonesError.message };

  return { id: study.id as string };
}
