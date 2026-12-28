"use server";

import { revalidatePath } from "next/cache";
import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";
import type { Answers } from "@/lib/builders/questionnaire-preview";
import { entryProblem, questionsOf, toRecord } from "@/lib/data-collection/entry";
import { noteLimitHit } from "@/lib/analytics/usage-count";

const ERRORS: Record<string, string> = {
  form_closed: "This form is closed, so it takes no new responses.",
  response_limit: "Your plan's responses for this month are used up. Saving starts again next month, or upgrade for more.",
  not_allowed: "Only the project's owner and editors can enter data.",
  form_not_found: "That form was not found.",
  bad_record: "Some answers could not be saved. Check them and try again.",
  storage_full: "Your plan's storage is full, so this response was not saved. Delete datasets or documents you no longer need, or upgrade for more.",
};

/**
 * Saves one response entered on the web (PR 20). The answers are checked again here against the questionnaire version the form was
 * published with, then stored by variable name.
 */
export async function submitResponse(studyId: string, formId: string, answers: Answers, others: Record<string, string>): Promise<{ recordNumber?: number; error?: string }> {
  if (!isUuid(formId)) return { error: ERRORS.form_not_found };
  const access = await requireProject(studyId, "write");
  if (!access.ok) return { error: access.error };
  const { supabase } = access;
  const { data: form } = await supabase.from("dc_forms").select("id, status, questionnaire_version_id").eq("id", formId).eq("study_id", studyId).maybeSingle();
  if (!form) return { error: ERRORS.form_not_found };
  const { data: version } = await supabase.from("study_questionnaire_versions").select("definition").eq("id", form.questionnaire_version_id).maybeSingle();
  const qs = questionsOf(version?.definition);
  if (!qs) return { error: "This form's questionnaire could not be read." };
  const clean: Answers = {}, cleanOthers: Record<string, string> = {};
  for (const q of qs) {
    const a = answers?.[q.id];
    if (typeof a === "string") clean[q.id] = a.slice(0, 2000);
    else if (Array.isArray(a)) clean[q.id] = a.filter((x): x is string => typeof x === "string").slice(0, 100);
    if (typeof others?.[q.id] === "string") cleanOthers[q.id] = others[q.id].slice(0, 2000);
  }
  const problem = entryProblem(qs, clean, cleanOthers);
  if (problem) return { error: `${problem.n ? `Question ${problem.n}: ` : ""}${problem.message}` };
  const { data, error } = await supabase.rpc("dc_submit_response", { p_form: formId, p_answers: toRecord(qs, clean, cleanOthers) });
  if (error) { await noteLimitHit(error.message); return { error: ERRORS[error.message] ?? "The response could not be saved. Try again." }; }
  revalidatePath(`/studies/${studyId}/questionnaires`);
  return { recordNumber: (data as { record_number: number }).record_number };
}
