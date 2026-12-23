"use server";

import { revalidatePath } from "next/cache";
import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";
import type { Answers } from "@/lib/builders/questionnaire-preview";
import { entryProblem, questionsOf, toRecord } from "@/lib/data-collection/entry";

const ERRORS: Record<string, string> = {
  reason_required: "Give a reason. It is kept in the response's history.",
  reason_too_long: "Keep the reason under 500 characters.",
  response_void: "Restore the response before editing it.",
  not_allowed: "Only the project's owner and editors can change responses.",
  response_not_found: "That response was not found.",
  bad_record: "Some answers could not be saved. Check them and try again.",
  storage_full: "Your plan's storage is full, so the longer answers were not saved. Delete datasets or documents you no longer need, or upgrade for more.",
};

async function access(studyId: string, responseId: string) {
  if (!isUuid(responseId)) return { error: ERRORS.response_not_found } as const;
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { error: a.error } as const;
  return { supabase: a.supabase } as const;
}

function done(studyId: string, formId?: string) {
  revalidatePath(`/studies/${studyId}/questionnaires`);
  if (formId) revalidatePath(`/studies/${studyId}/questionnaires/${formId}/responses`);
}

/** Replaces a response's answers after checking them against its questionnaire version; the reason goes in its history (PR 21). */
export async function updateResponse(studyId: string, responseId: string, answers: Answers, others: Record<string, string>, reason: string): Promise<{ changed?: number; error?: string }> {
  const a = await access(studyId, responseId);
  if ("error" in a) return { error: a.error };
  const { data: r } = await a.supabase.from("dc_responses").select("form_id, questionnaire_version_id").eq("id", responseId).eq("study_id", studyId).maybeSingle();
  if (!r) return { error: ERRORS.response_not_found };
  const { data: version } = await a.supabase.from("study_questionnaire_versions").select("definition").eq("id", r.questionnaire_version_id).maybeSingle();
  const qs = questionsOf(version?.definition);
  if (!qs) return { error: "This response's questionnaire could not be read." };
  const problem = entryProblem(qs, answers ?? {}, others ?? {});
  if (problem) return { error: `${problem.n ? `Question ${problem.n}: ` : ""}${problem.message}` };
  const { data, error } = await a.supabase.rpc("dc_update_response", { p_response: responseId, p_answers: toRecord(qs, answers, others ?? {}), p_reason: reason });
  if (error) return { error: ERRORS[error.message] ?? "The response could not be saved. Try again." };
  done(studyId, r.form_id as string);
  return { changed: (data as { changed: number }).changed };
}

/** Flags a response for a second look, or clears the flag. */
export async function flagResponse(studyId: string, responseId: string, flag: boolean, note: string): Promise<{ error?: string }> {
  const a = await access(studyId, responseId);
  if ("error" in a) return { error: a.error };
  const { error } = await a.supabase.rpc("dc_flag_response", { p_response: responseId, p_flag: flag, p_note: note });
  if (error) return { error: ERRORS[error.message] ?? "The flag could not be saved. Try again." };
  done(studyId);
  return {};
}

/** Voids a response (kept, left out of counts and datasets) or restores it. */
export async function voidResponse(studyId: string, responseId: string, voided: boolean, reason: string): Promise<{ error?: string }> {
  const a = await access(studyId, responseId);
  if ("error" in a) return { error: a.error };
  const { error } = await a.supabase.rpc("dc_void_response", { p_response: responseId, p_void: voided, p_reason: reason });
  if (error) return { error: ERRORS[error.message] ?? "The response could not be changed. Try again." };
  done(studyId);
  return {};
}
