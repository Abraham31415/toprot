"use server";

import { revalidatePath } from "next/cache";
import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";
import { cleanToolAnswers, toolById } from "@/lib/review/rob";
import { sameJson } from "@/lib/review/same-json";

// Risk of bias (20270303090000_review_risk_of_bias.sql). Row level security (members read; owners and editors write) decides what is
// allowed; these actions check the project role first so the message is clear, and keep only answers the tool knows.

const NOT_READY = "Risk of bias is not available yet. The database update that adds it has not been applied.";
const oneLine = (s: unknown, max: number) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export type SavedAssessment = {
  id: string; referenceId: string; tool: string; outcome: string; answers: unknown; overall: string | null; assessedBy: string | null; checkedBy: string | null;
  /** Set on a reviewer's own independent assessment; null on the agreed assessment, which plots use. */
  reviewerId?: string | null;
};
const DUAL_NOT_READY = "Independent assessments need a database update that has not been applied yet (20270319090000_review_dual_extraction.sql).";

/**
 * Saves one assessment (a new one when id is null). overall null means "use the judgement the tool suggests". A change after a check
 * takes the check off, since what was checked has changed.
 */
export async function saveAssessment(studyId: string, input: { id: string | null; referenceId: string; tool: string; outcome: string; answers: unknown; overall: string | null; own?: boolean }): Promise<{ ok: true; assessment: SavedAssessment } | { ok: false; error: string }> {
  if (!isUuid(studyId) || !isUuid(input?.referenceId) || (input.id !== null && !isUuid(input.id))) return { ok: false, error: "Invalid request." };
  const tool = toolById(input.tool);
  if (!tool) return { ok: false, error: "Choose a tool." };
  const answers = cleanToolAnswers(tool, input.answers);
  const overall = input.overall === null || input.overall === "" ? null : tool.levels.some((l) => l.id === input.overall) ? input.overall : undefined;
  if (overall === undefined) return { ok: false, error: "Unknown overall judgement." };
  const outcome = tool.perOutcome ? oneLine(input.outcome, 200) : "";
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  const { data: incl } = await a.supabase.from("reference_screening").select("full_text").eq("study_id", studyId).eq("reference_id", input.referenceId).maybeSingle();
  if (incl?.full_text !== "include") return { ok: false, error: "Only studies included at full text can be assessed." };
  const now = new Date().toISOString();
  const cols = (input.own ? "id, reference_id, tool, outcome, answers, overall, assessed_by, checked_by, reviewer_id" : "id, reference_id, tool, outcome, answers, overall, assessed_by, checked_by") as "id, reference_id, tool, outcome, answers, overall, assessed_by, checked_by";
  let res;
  if (input.id) {
    const { data: cur, error } = await a.supabase.from("review_rob_assessments").select("answers, overall, outcome").eq("id", input.id).eq("study_id", studyId).maybeSingle();
    if (error) return { ok: false, error: NOT_READY };
    if (!cur) return { ok: false, error: "That assessment was not found. Reload the page." };
    const same = sameJson(cur.answers, answers) && (cur.overall ?? null) === overall && cur.outcome === outcome;
    res = await a.supabase.from("review_rob_assessments")
      .update({ answers, overall, outcome, updated_by: a.userId, updated_at: now, ...(same ? {} : { checked_by: null, checked_at: null }) })
      .eq("id", input.id).eq("study_id", studyId).select(cols).single();
  } else {
    res = await a.supabase.from("review_rob_assessments")
      .insert({ study_id: studyId, reference_id: input.referenceId, tool: tool.id, outcome, answers, overall, assessed_by: a.userId, updated_by: a.userId, updated_at: now, ...(input.own ? { reviewer_id: a.userId } : {}) })
      .select(cols).single();
  }
  if (res.error || !res.data) {
    const msg = res.error?.code === "23505" ? (tool.perOutcome ? "This study already has an assessment with this tool for that outcome. Name a different outcome." : "This study already has an assessment with this tool.")
      : res.error?.code === "42P01" ? NOT_READY : res.error?.code === "42703" || res.error?.code === "PGRST204" ? DUAL_NOT_READY : "Could not save. Try again.";
    return { ok: false, error: msg };
  }
  const d = res.data as unknown as Record<string, unknown>;
  return { ok: true, assessment: { id: d.id as string, referenceId: d.reference_id as string, tool: d.tool as string, outcome: d.outcome as string, answers: d.answers, overall: (d.overall as string | null) ?? null, assessedBy: (d.assessed_by as string | null) ?? null, checkedBy: (d.checked_by as string | null) ?? null, reviewerId: ((d as { reviewer_id?: string | null }).reviewer_id) ?? null } };
}

export async function deleteAssessment(studyId: string, id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isUuid(studyId) || !isUuid(id)) return { ok: false, error: "Invalid request." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  const { error } = await a.supabase.from("review_rob_assessments").delete().eq("id", id).eq("study_id", studyId);
  if (error) return { ok: false, error: "Could not delete. Try again." };
  revalidatePath(`/studies/${studyId}/risk-of-bias`);
  return { ok: true };
}

/** Marks an assessment as checked by the signed-in person, or takes the mark off. The assessor cannot check their own assessment. */
export async function setAssessmentChecked(studyId: string, id: string, checked: boolean): Promise<{ ok: true; checkedBy: string | null } | { ok: false; error: string }> {
  if (!isUuid(studyId) || !isUuid(id) || typeof checked !== "boolean") return { ok: false, error: "Invalid request." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  const { data: cur } = await a.supabase.from("review_rob_assessments").select("assessed_by").eq("id", id).eq("study_id", studyId).maybeSingle();
  if (!cur) return { ok: false, error: "That assessment was not found. Reload the page." };
  if (checked && cur.assessed_by === a.userId) return { ok: false, error: "A second person checks the assessment. Ask another owner or editor of the project to check it." };
  const now = new Date().toISOString();
  const { error } = await a.supabase.from("review_rob_assessments")
    .update({ checked_by: checked ? a.userId : null, checked_at: checked ? now : null, updated_by: a.userId, updated_at: now })
    .eq("id", id).eq("study_id", studyId);
  if (error) return { ok: false, error: "Could not save. Try again." };
  return { ok: true, checkedBy: checked ? a.userId : null };
}
