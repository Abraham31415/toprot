"use server";

import { revalidatePath } from "next/cache";
import { requireProject } from "@/lib/collab/access";
import { cleanStageSettings, isStageId } from "@/lib/protocol/pathways";

/** Moves a project to a stage. Owners and editors may; no stage is ever locked, so any stage may be picked. */
export async function setStudyStage(studyId: string, stage: string): Promise<{ error?: string }> {
  if (!isStageId(stage)) return { error: "Pick one of the five stages." };
  const access = await requireProject(studyId, "write");
  if (!access.ok) return { error: access.error };
  const { error } = await access.supabase.rpc("set_study_stage", { p_study: studyId, p_stage: stage });
  if (error) {
    if (/set_study_stage|function/i.test(error.message)) return { error: "The stage could not be saved: the latest database update has not been run yet." };
    return { error: "The stage could not be saved. Please try again." };
  }
  revalidatePath(`/studies/${studyId}`, "layout");
  revalidatePath("/dashboard");
  return {};
}

/** Turns the optional protocol stage or the REC reminder on or off for a project. Owners and editors may. */
export async function setStudyStageSettings(studyId: string, settings: { protocol?: boolean; recWarning?: boolean }): Promise<{ error?: string }> {
  const clean = cleanStageSettings(settings);
  const access = await requireProject(studyId, "write");
  if (!access.ok) return { error: access.error };
  const { error } = await access.supabase.rpc("set_study_stage_settings", { p_study: studyId, p_settings: clean });
  if (error) {
    if (/set_study_stage_settings|function/i.test(error.message)) return { error: "The setting could not be saved: the latest database update has not been run yet." };
    return { error: "The setting could not be saved. Please try again." };
  }
  revalidatePath(`/studies/${studyId}`, "layout");
  revalidatePath("/dashboard");
  return {};
}
