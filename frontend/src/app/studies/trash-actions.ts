"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSessionUser } from "@/lib/supabase/profile";
import { isUuid } from "@/lib/collab/roles";
import { projectDeleteError, purgeProject } from "@/lib/collab/project-delete";

// Deleting and restoring a project. Every database function checks that the signed-in user owns the project.

export type TrashResult = { error?: string; message?: string };

async function me() {
  const user = await getSessionUser();
  return user ? user.id : null;
}

function refresh() {
  revalidatePath("/dashboard", "layout");
  revalidatePath("/shared");
  revalidatePath("/teams", "layout");
}

/** Moves a project to Trash. It can be restored for 30 days. */
export async function moveProjectToTrash(studyId: string): Promise<TrashResult> {
  const actor = await me();
  if (!actor) return { error: "Sign in to continue." };
  if (!isUuid(studyId)) return { error: "Unknown project." };
  const { error } = await createAdminClient().rpc("study_trash", { p_actor: actor, p_study: studyId });
  if (error) return { error: projectDeleteError(error.message) };
  refresh();
  return { message: "Moved to Trash. You can restore it from Trash for 30 days." };
}

/** Deletes a project for good, from the project itself or from Trash. The typed title must match. */
export async function deleteProjectForever(studyId: string, confirmTitle: string): Promise<TrashResult> {
  const actor = await me();
  if (!actor) return { error: "Sign in to continue." };
  if (!isUuid(studyId)) return { error: "Unknown project." };
  const db = createAdminClient();
  const { error } = await db.rpc("study_delete_now", { p_actor: actor, p_study: studyId, p_confirm_title: confirmTitle });
  if (error) return { error: projectDeleteError(error.message) };
  // The project is already closed. If a file cannot be removed now, the daily job finishes the job.
  const done = await purgeProject(db, studyId);
  refresh();
  return { message: done ? "Project deleted permanently." : "Project deleted. Its remaining files will be cleared within a day." };
}

/** Restores a project from Trash. */
export async function restoreProject(studyId: string): Promise<TrashResult> {
  const actor = await me();
  if (!actor) return { error: "Sign in to continue." };
  if (!isUuid(studyId)) return { error: "Unknown project." };
  const { error } = await createAdminClient().rpc("study_restore", { p_actor: actor, p_study: studyId });
  if (error) return { error: projectDeleteError(error.message) };
  refresh();
  revalidatePath(`/studies/${studyId}`, "layout");
  return { message: "Project restored." };
}
