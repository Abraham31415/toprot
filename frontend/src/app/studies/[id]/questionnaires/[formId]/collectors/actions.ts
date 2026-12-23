"use server";

import { revalidatePath } from "next/cache";
import { requireProject } from "@/lib/collab/access";
import { isEmail, isUuid } from "@/lib/collab/roles";
import { collectorError, collectorInviteText, collectorLink, parseTarget, resolution, type Difference } from "@/lib/data-collection/collectors";
import { sendEmail } from "@/lib/email/send";
import { checkRateLimit } from "@/lib/rate-limit";
import { SITE_URL } from "@/lib/site";

type Result = { error?: string };
const page = (studyId: string, formId: string) => `/studies/${studyId}/questionnaires/${formId}/collectors`;

async function writer(studyId: string, formId: string) {
  if (!isUuid(formId)) return { error: collectorError("form_not_found", "") } as const;
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { error: a.error } as const;
  const { data: form } = await a.supabase.from("dc_forms").select("id").eq("id", formId).eq("study_id", studyId).maybeSingle();
  if (!form) return { error: collectorError("form_not_found", "") } as const;
  return { a } as const;
}

/**
 * Invites a collector by email and assigns them to this form. The email is sent when email is set up; the link is always returned so
 * it can be shared by hand. `emailed` is true only when the email provider accepted the message.
 */
export async function inviteCollector(studyId: string, formId: string, email: string, name: string): Promise<Result & { link?: string | null; emailed?: boolean }> {
  const w = await writer(studyId, formId);
  if ("error" in w) return { error: w.error };
  const address = String(email ?? "").trim().toLowerCase();
  if (!isEmail(address)) return { error: collectorError("bad_email", "") };
  const gate = checkRateLimit(`dc-collector:${w.a.userId}`, { limit: 40, windowMs: 3600_000 });
  if (!gate.ok) return { error: "Too many invitations. Try again later." };
  const { supabase } = w.a;
  const { data, error } = await supabase.rpc("dc_collector_invite", { p_study: studyId, p_email: address, p_name: String(name ?? "").trim().slice(0, 120) || null });
  if (error || !data) return { error: collectorError(error?.message, "The collector could not be invited. Try again.") };
  const made = data as { id: string; status: string; token: string | null };
  await supabase.rpc("dc_assign_form", { p_form: formId, p_collector: made.id, p_on: true, p_target: null });
  revalidatePath(page(studyId, formId));
  if (!made.token) return { link: null, emailed: false };
  const link = collectorLink(SITE_URL, made.token);
  const [{ data: study }, { data: me }] = await Promise.all([
    supabase.from("studies").select("title").eq("id", studyId).maybeSingle(),
    supabase.from("profiles").select("full_name").eq("id", w.a.userId).maybeSingle(),
  ]);
  const mail = collectorInviteText({ inviterName: (me?.full_name as string | null) || "A ToProt user", projectTitle: (study?.title as string | null) || "a research project", link });
  const sent = await sendEmail({ to: address, ...mail });
  return { link, emailed: sent.status === "provider_accepted" };
}

export async function removeCollector(studyId: string, formId: string, collectorId: string): Promise<Result> {
  const w = await writer(studyId, formId);
  if ("error" in w) return { error: w.error };
  if (!isUuid(collectorId)) return { error: collectorError("collector_not_found", "") };
  const { error } = await w.a.supabase.rpc("dc_collector_remove", { p_collector: collectorId });
  if (error) return { error: collectorError(error.message, "The collector could not be removed.") };
  revalidatePath(page(studyId, formId));
  return {};
}

export async function assignCollector(studyId: string, formId: string, collectorId: string, on: boolean, target: string): Promise<Result> {
  const w = await writer(studyId, formId);
  if ("error" in w) return { error: w.error };
  if (!isUuid(collectorId)) return { error: collectorError("collector_not_found", "") };
  const t = parseTarget(target);
  if (!t.ok) return { error: collectorError("bad_target", "") };
  const { error } = await w.a.supabase.rpc("dc_assign_form", { p_form: formId, p_collector: collectorId, p_on: !!on, p_target: t.value });
  if (error) return { error: collectorError(error.message, "The assignment could not be saved.") };
  revalidatePath(page(studyId, formId));
  return {};
}

export async function setDoubleEntry(studyId: string, formId: string, on: boolean): Promise<Result> {
  const w = await writer(studyId, formId);
  if ("error" in w) return { error: w.error };
  const { error } = await w.a.supabase.rpc("dc_set_double_entry", { p_form: formId, p_on: !!on });
  if (error) return { error: collectorError(error.message, "Double entry could not be changed.") };
  revalidatePath(page(studyId, formId));
  return {};
}

/** Keeps the chosen value for each difference between the two entries; the response is then verified and its history records it. */
export async function resolveCheck(studyId: string, formId: string, responseId: string, differences: Record<string, Difference>, picks: Record<string, string>): Promise<Result> {
  const w = await writer(studyId, formId);
  if ("error" in w) return { error: w.error };
  if (!isUuid(responseId)) return { error: "That response was not found." };
  const r = resolution(differences ?? {}, picks ?? {});
  if ("missing" in r) return { error: collectorError("unresolved", "") };
  const { error } = await w.a.supabase.rpc("dc_resolve_check", { p_response: responseId, p_values: r.values, p_reason: null });
  if (error) return { error: collectorError(error.message, "The cross-check could not be saved.") };
  revalidatePath(page(studyId, formId));
  revalidatePath(`/studies/${studyId}/questionnaires/${formId}/responses`);
  return {};
}
