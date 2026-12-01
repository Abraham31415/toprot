"use server";

import { revalidatePath } from "next/cache";
import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";
import { CONTEXT_MAX_CHARS, cleanContext } from "@/lib/assistant/project-context";

export type SaveContextResult = { ok: true; revision: number } | { ok: false; error: string; conflict?: boolean };

/**
 * Saves the shared project context. `revision` is the revision the editor started from (0 when there was none); the save is refused
 * when someone saved a newer one in the meantime. Row level security also requires owner or editor access.
 */
export async function saveProjectContext(studyId: string, body: string, revision: number): Promise<SaveContextResult> {
  if (!isUuid(studyId)) return { ok: false, error: "Invalid project." };
  if (!Number.isInteger(revision) || revision < 0) return { ok: false, error: "Invalid request." };
  if (String(body ?? "").length > CONTEXT_MAX_CHARS + 1000) return { ok: false, error: `The context can be up to ${CONTEXT_MAX_CHARS.toLocaleString("en-GB")} characters.` };
  const text = cleanContext(body);
  const access = await requireProject(studyId, "write");
  if (!access.ok) return { ok: false, error: access.error };
  const db = access.supabase;
  const now = new Date().toISOString();
  const conflict = { ok: false as const, error: "Someone else saved the context while you were editing. Copy your text, reload, and apply your changes again.", conflict: true };

  if (revision === 0) {
    const { error } = await db.from("project_contexts").insert({ study_id: studyId, body: text, revision: 1, updated_by: access.userId, updated_at: now });
    if (error) return error.message.includes("duplicate key") ? conflict : { ok: false, error: "Could not save. Try again." };
    revalidatePath(`/studies/${studyId}/context`);
    return { ok: true, revision: 1 };
  }
  const { data, error } = await db.from("project_contexts")
    .update({ body: text, revision: revision + 1, updated_by: access.userId, updated_at: now })
    .eq("study_id", studyId).eq("revision", revision).select("revision");
  if (error) return { ok: false, error: "Could not save. Try again." };
  if (!data?.length) return conflict;
  revalidatePath(`/studies/${studyId}/context`);
  return { ok: true, revision: revision + 1 };
}
