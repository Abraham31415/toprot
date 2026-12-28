"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { createClient } from "@/lib/supabase/server";
import { noteLimitHit } from "@/lib/analytics/usage-count";

/**
 * Starts a data collection project (PR 25): questionnaires and datasets without a research protocol. It does not count toward the
 * plan's research projects. Opens on its questionnaires, or on Data Studio to upload a dataset.
 */
export async function createCollectionProject(formData: FormData): Promise<void> {
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  const title = String(formData.get("title") ?? "").replace(/\s+/g, " ").trim().slice(0, 200) || "Data collection";
  const start = formData.get("start") === "data" ? "data" : "questionnaires";
  const supabase = await createClient();
  const { data, error } = await supabase.from("studies").insert({ owner_id: profile.id, title, kind: "collection" }).select("id").single();
  if (error) await noteLimitHit(error.message);
  if (error || !data) redirect(`/data-studio?error=${encodeURIComponent(error?.message.includes("collection_limit") ? "You have 20 data collection projects, the most an account can have. Delete one first." : "The project could not be created. Try again.")}`);
  revalidatePath("/dashboard");
  redirect(`/studies/${data.id}/${start}`);
}

const MOVE_ERRORS: Record<string, string> = {
  not_allowed: "Only the owner of this data collection project can move its questionnaires.",
  not_a_collection: "Only questionnaires in a data collection project can be moved this way.",
  bad_target: "Choose a research project you can edit.",
  questionnaire_not_found: "That questionnaire was not found.",
};

/** Moves a questionnaire, its form, responses and dataset into a research project, where that project's roles apply (PR 25). */
export async function moveQuestionnaire(studyId: string, questionnaireId: string, targetId: string): Promise<{ error?: string }> {
  if (!isUuid(questionnaireId) || !isUuid(targetId)) return { error: MOVE_ERRORS.bad_target };
  const access = await requireProject(studyId, "write");
  if (!access.ok) return { error: access.error };
  const { error } = await access.supabase.rpc("dc_move_questionnaire", { p_questionnaire: questionnaireId, p_target: targetId });
  if (error) return { error: MOVE_ERRORS[error.message] ?? "The questionnaire could not be moved. Try again." };
  revalidatePath(`/studies/${studyId}/questionnaires`);
  revalidatePath(`/studies/${targetId}/questionnaires`);
  return {};
}
