"use server";

import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { createStudyRecord } from "@/lib/protocol/create-study";
import { designPathway } from "@/lib/protocol/pathways";
import { stageHref } from "@/lib/protocol/stage-tabs";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { isUuid } from "@/lib/collab/roles";

export type CreateStudyState = { error?: string } | undefined;

export async function createStudy(
  _prevState: CreateStudyState,
  formData: FormData,
): Promise<CreateStudyState> {
  const title = (formData.get("title") as string)?.trim();
  if (!title) return { error: "Study title is required." };

  const profile = await getCurrentProfile();
  if (!profile) return { error: "Sign in to create a study." };

  const studyDesign = String(formData.get("study_design") ?? "").trim();
  // Unticked boxes are not sent, so each switch also sends a hidden "present" field.
  const stageSettings: Record<string, boolean> = {};
  for (const key of ["protocol", "recWarning"]) {
    if (formData.get(`stage_${key}_present`)) stageSettings[key] = formData.get(`stage_${key}`) === "on";
  }

  // From a team's Projects tab the form sends the team, so the project starts as a team project with the same setup as any other.
  const teamRaw = String(formData.get("team_id") ?? "");
  const teamId = isUuid(teamRaw) ? teamRaw : null;
  const r = await createStudyRecord(await createClient(), profile.id, title, { studyDesign, stageSettings, teamId });
  if (r.error !== undefined) return { error: r.error };
  if (teamId) revalidatePath(`/teams/${teamId}`, "layout");

  // With a design the project opens at its next stage (the protocol, or the manuscript for a case report); without one, at the protocol.
  redirect(studyDesign ? stageHref(r.id, r.stage, designPathway(studyDesign)) : `/studies/${r.id}/protocol`);
}
