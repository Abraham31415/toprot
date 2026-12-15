"use server";

import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { MILESTONE_TYPES } from "@/lib/protocol/milestones";
import { redirect } from "next/navigation";

export type CreateStudyState = { error?: string } | undefined;

export async function createStudy(
  _prevState: CreateStudyState,
  formData: FormData,
): Promise<CreateStudyState> {
  const title = (formData.get("title") as string)?.trim();
  if (!title) return { error: "Study title is required." };

  const profile = await getCurrentProfile();
  if (!profile) return { error: "Sign in to create a study." };

  const supabase = await createClient();

  const { data: study, error: studyError } = await supabase
    .from("studies")
    .insert({ owner_id: profile.id, title })
    .select("id")
    .single();

  if (studyError?.message?.includes("plan_project_limit")) {
    return { error: `You have reached the project limit for your plan${studyError.details ? ` (${studyError.details})` : ""}. Delete a project you no longer need, or open Billing to see the plans.` };
  }
  if (studyError || !study) {
    return { error: studyError?.message ?? "Could not create study." };
  }

  const { error: versionError } = await supabase
    .from("protocol_versions")
    .insert({ study_id: study.id, version_number: 1, status: "draft", study_title: title });

  if (versionError) {
    return { error: versionError.message };
  }

  const { error: milestonesError } = await supabase
    .from("milestones")
    .insert(MILESTONE_TYPES.map((milestone_type) => ({ study_id: study.id, milestone_type })));

  if (milestonesError) {
    return { error: milestonesError.message };
  }

  redirect(`/studies/${study.id}/protocol`);
}
