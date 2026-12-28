"use server";

import { revalidatePath } from "next/cache";
import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";
import { FORM_ERRORS } from "@/lib/data-collection/forms";
import { PUBLIC_ERRORS } from "@/lib/data-collection/public-link";
import { noteLimitHit } from "@/lib/analytics/usage-count";

/** Publishes the questionnaire's latest saved version as an open form, or moves its form to that version (PR 19). */
export async function publishForm(studyId: string, questionnaireId: string): Promise<{ error?: string }> {
  if (!isUuid(questionnaireId)) return { error: FORM_ERRORS.questionnaire_not_found };
  const access = await requireProject(studyId, "write");
  if (!access.ok) return { error: access.error };
  const { error } = await access.supabase.rpc("dc_publish_form", { p_study: studyId, p_questionnaire: questionnaireId });
  if (error) { await noteLimitHit(error.message); return { error: FORM_ERRORS[error.message] ?? "The form could not be published. Try again." }; }
  revalidatePath(`/studies/${studyId}/questionnaires`);
  return {};
}

/** Opens or closes a form. A closed form keeps its responses. */
export async function setFormStatus(studyId: string, formId: string, status: "open" | "closed"): Promise<{ error?: string }> {
  if (!isUuid(formId) || (status !== "open" && status !== "closed")) return { error: FORM_ERRORS.form_not_found };
  const access = await requireProject(studyId, "write");
  if (!access.ok) return { error: access.error };
  const { error } = await access.supabase.rpc("dc_set_form_status", { p_form: formId, p_status: status });
  if (error) { await noteLimitHit(error.message); return { error: FORM_ERRORS[error.message] ?? "The form could not be changed. Try again." }; }
  revalidatePath(`/studies/${studyId}/questionnaires`);
  return {};
}

/** Turns a form's public link on or off, with the consent text respondents see first, an optional cap and closing date (PR 22). */
export async function setPublicLink(studyId: string, formId: string, input: { on: boolean; consent: string; maxResponses: string; closesOn: string }): Promise<{ token?: string; error?: string }> {
  if (!isUuid(formId)) return { error: FORM_ERRORS.form_not_found };
  const access = await requireProject(studyId, "write");
  if (!access.ok) return { error: access.error };
  const cap = input.maxResponses.trim() ? Number(input.maxResponses) : null;
  if (cap !== null && (!Number.isInteger(cap) || cap < 1 || cap > 1_000_000)) return { error: PUBLIC_ERRORS.bad_cap };
  const closes = input.closesOn.trim() || null;
  if (closes && !/^\d{4}-\d{2}-\d{2}$/.test(closes)) return { error: "Enter the closing date as a date." };
  const { data, error } = await access.supabase.rpc("dc_set_public_link", { p_form: formId, p_on: input.on, p_consent: input.consent, p_max: cap, p_closes: closes });
  if (error) return { error: PUBLIC_ERRORS[error.message] ?? FORM_ERRORS[error.message] ?? "The link could not be saved. Try again." };
  revalidatePath(`/studies/${studyId}/questionnaires`);
  return { token: (data as { token: string }).token };
}

/** Sets or clears a form's round label (for example Baseline or 6-month follow-up), used when merging rounds in Data Studio. */
export async function setFormRound(studyId: string, formId: string, label: string): Promise<{ error?: string }> {
  if (!isUuid(formId)) return { error: FORM_ERRORS.form_not_found };
  const access = await requireProject(studyId, "write");
  if (!access.ok) return { error: access.error };
  const clean = label.replace(/\s+/g, " ").trim();
  if (clean.length > 60) return { error: "Keep the round label to 60 characters." };
  const { error } = await access.supabase.rpc("dc_set_form_round", { p_form: formId, p_label: clean });
  if (error) return { error: /dc_set_form_round|function/.test(error.message) ? "Round labels need a database update that has not been applied yet." : FORM_ERRORS[error.message] ?? "The round could not be saved. Try again." };
  revalidatePath(`/studies/${studyId}/questionnaires`);
  return {};
}
