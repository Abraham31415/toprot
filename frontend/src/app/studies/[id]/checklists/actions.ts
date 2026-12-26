"use server";

import { revalidatePath } from "next/cache";
import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";
import { getChecklist, isItemStatus, type ItemStatus } from "@/lib/checklists/data";

export type SaveItemResult = { ok: true } | { ok: false; error: string };

/** Saves one item's mark. Row level security also requires owner or editor access; this checks first so the message is clear. */
export async function saveChecklistItem(
  studyId: string, checklistId: string, itemKey: string, patch: { status: ItemStatus; location: string; note: string },
): Promise<SaveItemResult> {
  if (!isUuid(studyId)) return { ok: false, error: "Invalid project." };
  const checklist = getChecklist(checklistId);
  if (!checklist || !checklist.items.some((i) => i.key === itemKey)) return { ok: false, error: "Unknown checklist item." };
  if (!isItemStatus(patch.status)) return { ok: false, error: "Unknown status." };
  const location = String(patch.location ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  const note = String(patch.note ?? "").trim().slice(0, 1000);

  const access = await requireProject(studyId, "write");
  if (!access.ok) return { ok: false, error: access.error };
  const { error } = await access.supabase.from("reporting_checklist_items").upsert(
    { study_id: studyId, checklist: checklist.id, item_key: itemKey, status: patch.status, location, note, updated_by: access.userId, updated_at: new Date().toISOString() },
    { onConflict: "study_id,checklist,item_key" },
  );
  if (error) return { ok: false, error: error.code === "23514" ? `${checklist.name} needs a database update that has not been applied yet (20270321090000_prisma_scr_and_p_checklists.sql).` : "Could not save. Try again." };
  revalidatePath(`/studies/${studyId}/checklists`);
  return { ok: true };
}
