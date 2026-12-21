"use server";

import { revalidatePath } from "next/cache";
import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";
import { countWords, validateDoc } from "@/lib/writing/doc";
import { buildLiteratureReviewDoc, type LiteratureReviewMode } from "@/lib/writing/templates";
import { sizedObjectives } from "@/lib/protocol/objective-sample-size";
import type { LinkableObjective } from "@/lib/protocol/objective-links";

// Chapter two of the protocol, the literature review, as a Writing document tied to the protocol version (reorganisation plan, PR 12).

const MAX_THEMES = 15;

/**
 * Starts chapter two: a literature review document with a heading per specific objective, or per theme the author names, and links
 * it to the draft protocol version. When the version already has one that still exists, that one is returned instead.
 */
export async function startLiteratureReview(studyId: string, versionId: string, mode: string, themes: unknown): Promise<{ id?: string; error?: string }> {
  if (!isUuid(studyId) || !isUuid(versionId) || (mode !== "objective" && mode !== "theme")) return { error: "Invalid request." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { error: a.error };
  const db = a.supabase;
  const { data: v } = await db.from("protocol_versions").select("*").eq("id", versionId).eq("study_id", studyId).maybeSingle();
  if (!v) return { error: "That protocol version was not found." };
  const version = v as { status: string; study_title?: string | null; literature_review_id?: string | null };
  if (!("literature_review_id" in version)) return { error: "The literature review cannot be started yet: the database update for it has not been applied." };
  if (version.literature_review_id) {
    const { data: existing } = await db.from("manuscripts").select("id").eq("id", version.literature_review_id).maybeSingle();
    if (existing) return { id: existing.id as string };
  }
  if (version.status !== "draft") return { error: "This version is locked, so it can no longer be edited." };

  let items: string[] = [];
  if (mode === "objective") {
    const { data: objs } = await db.from("protocol_objectives").select("*").eq("protocol_version_id", versionId).order("display_order");
    items = sizedObjectives((objs ?? []) as LinkableObjective[]).filter((o) => o.objective_type === "secondary").map((o) => o.description);
    if (!items.length) return { error: "Add your specific objectives first, or organise the review by theme." };
  } else {
    items = (Array.isArray(themes) ? themes : []).map((t) => String(t ?? "").replace(/\s+/g, " ").trim().slice(0, 200)).filter(Boolean).slice(0, MAX_THEMES);
  }
  const content = validateDoc(buildLiteratureReviewDoc(mode as LiteratureReviewMode, items));
  const { data: ms, error } = await db.from("manuscripts")
    .insert({ study_id: studyId, title: "Literature review", template: "literature_review", content, word_count: countWords(content), created_by: a.userId })
    .select("id").single();
  if (error || !ms) return { error: "Could not create the literature review. Check that you can edit this project." };
  const id = ms.id as string;
  const { data: saved, error: linkError } = await db.rpc("save_protocol_section", {
    p_version: versionId, p_base: { literature_review_id: version.literature_review_id ?? null }, p_patch: { literature_review_id: id },
  });
  if (linkError || (saved as { ok?: boolean } | null)?.ok === false) {
    // Not linked, so the new document would be an orphan: remove it rather than leave two.
    await db.from("manuscripts").delete().eq("id", id);
    return { error: "Someone changed this protocol at the same time. Reload the page and try again." };
  }
  revalidatePath(`/studies/${studyId}/protocol`);
  revalidatePath(`/studies/${studyId}/writing`);
  return { id };
}
