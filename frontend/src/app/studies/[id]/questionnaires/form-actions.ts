"use server";

import { revalidatePath } from "next/cache";
import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";
import { FORM_ERRORS } from "@/lib/data-collection/forms";

/** Publishes the questionnaire's latest saved version as an open form, or moves its form to that version (PR 19). */
export async function publishForm(studyId: string, questionnaireId: string): Promise<{ error?: string }> {
  if (!isUuid(questionnaireId)) return { error: FORM_ERRORS.questionnaire_not_found };
  const access = await requireProject(studyId, "write");
  if (!access.ok) return { error: access.error };
  const { error } = await access.supabase.rpc("dc_publish_form", { p_study: studyId, p_questionnaire: questionnaireId });
  if (error) return { error: FORM_ERRORS[error.message] ?? "The form could not be published. Try again." };
  revalidatePath(`/studies/${studyId}/questionnaires`);
  return {};
}

/** Opens or closes a form. A closed form keeps its responses. */
export async function setFormStatus(studyId: string, formId: string, status: "open" | "closed"): Promise<{ error?: string }> {
  if (!isUuid(formId) || (status !== "open" && status !== "closed")) return { error: FORM_ERRORS.form_not_found };
  const access = await requireProject(studyId, "write");
  if (!access.ok) return { error: access.error };
  const { error } = await access.supabase.rpc("dc_set_form_status", { p_form: formId, p_status: status });
  if (error) return { error: FORM_ERRORS[error.message] ?? "The form could not be changed. Try again." };
  revalidatePath(`/studies/${studyId}/questionnaires`);
  return {};
}
