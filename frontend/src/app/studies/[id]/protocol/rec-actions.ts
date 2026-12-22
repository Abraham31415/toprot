"use server";

import { revalidatePath } from "next/cache";
import { requireProject } from "@/lib/collab/access";
import { REC_REFERENCE_MAX, checkRecDate, isRecLetterPath } from "@/lib/protocol/rec";

const MESSAGES: Record<string, string> = {
  not_owner: "Only the project owner can mark the protocol REC approved.",
  version_superseded: "This version has been replaced by a newer one. Mark the current version instead.",
  bad_date: "Check the approval date.",
};

/**
 * Sets the REC approval mark on a protocol version (reorganisation plan, PR 15). A draft is registered (locked) at the same time.
 * The letter, if any, was uploaded by the browser into the version's folder first.
 */
export async function markRecApproval(studyId: string, versionId: string, input: { date: string; reference: string; letterPath: string | null }): Promise<{ error?: string }> {
  const access = await requireProject(studyId, "lock_protocol");
  if (!access.ok) return { error: access.error };
  const dateError = checkRecDate(input.date);
  if (dateError) return { error: dateError };
  const reference = input.reference.trim();
  if (reference.length > REC_REFERENCE_MAX) return { error: "The reference number is too long." };
  if (input.letterPath && !isRecLetterPath(input.letterPath, studyId, versionId)) return { error: "The letter could not be attached. Upload it again." };
  const { error } = await access.supabase.rpc("mark_rec_approval", { p_version: versionId, p_date: input.date, p_reference: reference || null, p_letter_path: input.letterPath });
  if (error) return { error: MESSAGES[error.message] ?? "The mark could not be saved. Try again." };
  revalidate(studyId);
  return {};
}

/** Takes the mark off, for a mark set by mistake. The version stays locked; its letter is deleted. */
export async function clearRecApproval(studyId: string, versionId: string): Promise<{ error?: string }> {
  const access = await requireProject(studyId, "lock_protocol");
  if (!access.ok) return { error: access.error };
  const { data: v } = await access.supabase.from("protocol_versions").select("rec_letter_path").eq("id", versionId).eq("study_id", studyId).maybeSingle();
  const { error } = await access.supabase.rpc("mark_rec_approval", { p_version: versionId, p_date: null, p_reference: null, p_letter_path: null });
  if (error) return { error: MESSAGES[error.message] ?? "The mark could not be removed. Try again." };
  const path = (v as { rec_letter_path?: string | null } | null)?.rec_letter_path;
  if (path && isRecLetterPath(path, studyId, versionId)) await access.supabase.storage.from("protocol-outputs").remove([path]);
  revalidate(studyId);
  return {};
}

/** A short-lived link to view the approval letter. Anyone who can read the project can open it. */
export async function recLetterUrl(studyId: string, versionId: string): Promise<{ url?: string; error?: string }> {
  const access = await requireProject(studyId, "read");
  if (!access.ok) return { error: access.error };
  const { data: v } = await access.supabase.from("protocol_versions").select("rec_letter_path").eq("id", versionId).eq("study_id", studyId).maybeSingle();
  const path = (v as { rec_letter_path?: string | null } | null)?.rec_letter_path;
  if (!path || !isRecLetterPath(path, studyId, versionId)) return { error: "No letter is attached." };
  const { data, error } = await access.supabase.storage.from("protocol-outputs").createSignedUrl(path, 120);
  return error || !data ? { error: "The letter could not be opened." } : { url: data.signedUrl };
}

function revalidate(studyId: string) {
  revalidatePath(`/studies/${studyId}/protocol`);
  revalidatePath(`/studies/${studyId}/milestones`);
  revalidatePath(`/studies/${studyId}`);
  revalidatePath("/dashboard");
}
