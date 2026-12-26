"use server";

import { revalidatePath } from "next/cache";
import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";

// Reports of the same study, and collections found by other methods. Row level security (owners and editors write) decides what is
// allowed; these check the role first so the message is clear.

type Out = { ok: true } | { ok: false; error: string };
const notReady = (e: { code?: string; message?: string } | null) => !!e && (e.code === "42P01" || e.code === "PGRST205" || e.code === "42703" || e.code === "PGRST204" || /review_report_links|other_methods/.test(e.message ?? ""));
const NOT_READY = "This needs a database update that has not been applied yet (20270318090000_review_study_reports.sql).";

/**
 * Ties a report included at full text to the main report of the study it belongs to, or unties it (mainId null). A report that is
 * itself the main report of others cannot be tied to another study until those are untied, so studies never chain.
 */
export async function setReportLink(studyId: string, referenceId: string, mainId: string | null): Promise<Out> {
  if (!isUuid(studyId) || !isUuid(referenceId) || (mainId !== null && (!isUuid(mainId) || mainId === referenceId))) return { ok: false, error: "Invalid request." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  if (mainId === null) {
    const { error } = await a.supabase.from("review_report_links").delete().eq("study_id", studyId).eq("reference_id", referenceId);
    if (error) return { ok: false, error: notReady(error) ? NOT_READY : "Could not save. Try again." };
    revalidatePath(`/studies/${studyId}/extraction`); revalidatePath(`/studies/${studyId}/risk-of-bias`);
    return { ok: true };
  }
  const [screened, own, ofMain] = await Promise.all([
    a.supabase.from("reference_screening").select("reference_id").eq("study_id", studyId).eq("full_text", "include").in("reference_id", [referenceId, mainId]),
    a.supabase.from("review_report_links").select("reference_id").eq("study_id", studyId).eq("main_reference_id", referenceId).limit(1),
    a.supabase.from("review_report_links").select("main_reference_id").eq("study_id", studyId).eq("reference_id", mainId).maybeSingle(),
  ]);
  if (own.error || ofMain.error) return { ok: false, error: notReady(own.error ?? ofMain.error) ? NOT_READY : "Could not save. Try again." };
  if ((screened.data ?? []).length !== 2) return { ok: false, error: "Both reports must be included at full text." };
  if ((own.data ?? []).length) return { ok: false, error: "Other reports belong to this one's study. Move them first." };
  // Linking to a report that belongs to another study links to that study's main report.
  const main = (ofMain.data?.main_reference_id as string | undefined) ?? mainId;
  if (main === referenceId) return { ok: false, error: "A report cannot belong to its own study twice." };
  const { error } = await a.supabase.from("review_report_links").upsert(
    { study_id: studyId, reference_id: referenceId, main_reference_id: main, linked_by: a.userId, created_at: new Date().toISOString() },
    { onConflict: "study_id,reference_id" },
  );
  if (error) return { ok: false, error: notReady(error) ? NOT_READY : "Could not save. Try again." };
  revalidatePath(`/studies/${studyId}/extraction`); revalidatePath(`/studies/${studyId}/risk-of-bias`);
  return { ok: true };
}

/** Marks a collection's records as found by other methods (citation searching, websites), for the PRISMA diagram's second column. */
export async function setCollectionOtherMethods(studyId: string, collectionId: string, on: boolean): Promise<Out> {
  if (!isUuid(studyId) || !isUuid(collectionId) || typeof on !== "boolean") return { ok: false, error: "Invalid request." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  const { error } = await a.supabase.from("reference_collections").update({ other_methods: on }).eq("study_id", studyId).eq("id", collectionId);
  if (error) return { ok: false, error: notReady(error) ? NOT_READY : "Could not save. Try again." };
  revalidatePath(`/studies/${studyId}/screening`);
  return { ok: true };
}
