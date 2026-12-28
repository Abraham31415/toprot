"use server";

import { revalidatePath } from "next/cache";
import { isUuid } from "@/lib/collab/roles";
import type { Answers } from "@/lib/builders/questionnaire-preview";
import { collectorError } from "@/lib/data-collection/collectors";
import { entryProblem, questionsOf, toRecord } from "@/lib/data-collection/entry";
import { createClient } from "@/lib/supabase/server";
import { noteLimitHit } from "@/lib/analytics/usage-count";

/** Answers kept to the questions asked, with the same length limits as team entry. */
function clean(definition: unknown, answers: Answers, others: Record<string, string>) {
  const qs = questionsOf(definition);
  if (!qs) return { error: "This form's questionnaire could not be read." } as const;
  const a: Answers = {}, o: Record<string, string> = {};
  for (const q of qs) {
    const v = answers?.[q.id];
    if (typeof v === "string") a[q.id] = v.slice(0, 2000);
    else if (Array.isArray(v)) a[q.id] = v.filter((x): x is string => typeof x === "string").slice(0, 100);
    if (typeof others?.[q.id] === "string") o[q.id] = others[q.id].slice(0, 2000);
  }
  const problem = entryProblem(qs, a, o);
  if (problem) return { error: `${problem.n ? `Question ${problem.n}: ` : ""}${problem.message}` } as const;
  return { record: toRecord(qs, a, o) } as const;
}

/** A collector saves one response to a form assigned to them. */
export async function submitAsCollector(formId: string, answers: Answers, others: Record<string, string>): Promise<{ recordNumber?: number; error?: string }> {
  if (!isUuid(formId)) return { error: collectorError("form_not_found", "") };
  const supabase = await createClient();
  const { data: form, error: fe } = await supabase.rpc("dc_collector_form", { p_form: formId });
  if (fe || !form) return { error: collectorError(fe?.message, "This form is not available.") };
  const c = clean((form as { definition: unknown }).definition, answers, others);
  if ("error" in c) return { error: c.error };
  const { data, error } = await supabase.rpc("dc_submit_response", { p_form: formId, p_answers: c.record });
  if (error) { await noteLimitHit(error.message); return { error: collectorError(error.message, "The response could not be saved. Try again.") }; }
  revalidatePath(`/collect/${formId}`);
  return { recordNumber: (data as { record_number: number }).record_number };
}

/** The blind second entry of a record (double entry). */
export async function submitSecondEntry(responseId: string, answers: Answers, others: Record<string, string>): Promise<{ matched?: boolean; error?: string }> {
  if (!isUuid(responseId)) return { error: "That record was not found." };
  const supabase = await createClient();
  const { data: info, error: ie } = await supabase.rpc("dc_second_entry_form", { p_response: responseId });
  if (ie || !info) return { error: collectorError(ie?.message, "This record is not available.") };
  const c = clean((info as { definition: unknown }).definition, answers, others);
  if ("error" in c) return { error: c.error };
  const { data, error } = await supabase.rpc("dc_second_entry_save", { p_response: responseId, p_answers: c.record });
  if (error) return { error: collectorError(error.message, "The second entry could not be saved. Try again.") };
  const i = info as { form_id: string; study_id: string };
  revalidatePath(`/collect/${i.form_id}`);
  revalidatePath(`/studies/${i.study_id}/questionnaires/${i.form_id}/collectors`);
  return { matched: (data as { matched: boolean }).matched };
}

export async function acceptCollector(token: string): Promise<{ error?: string; formPath?: string }> {
  if (!/^[0-9a-f]{64}$/.test(String(token ?? ""))) return { error: collectorError("invitation_invalid", "") };
  const supabase = await createClient();
  const { error } = await supabase.rpc("dc_collector_accept", { p_token: token });
  if (error) return { error: collectorError(error.message, "The invitation could not be accepted.") };
  revalidatePath("/collect");
  return { formPath: "/collect" };
}
