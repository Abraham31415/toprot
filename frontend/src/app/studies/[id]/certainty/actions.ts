"use server";

import { revalidatePath } from "next/cache";
import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";
import { cleanDomains, cleanUpgrades, type GradeOutcome } from "@/lib/review/grade";
import { GRADE_COLUMNS, gradeOutcome, reviewTable, type GradeRow, type ReviewTable, type ReviewTableId } from "@/lib/review/report-data";

// Certainty of evidence (20270320090000_review_grade.sql). Row level security (members read; owners and editors write) decides what is
// allowed; these actions check the project role first so the message is clear, and keep only judgements GRADE knows.

const NOT_READY = "Certainty of evidence is not available yet. The database update that adds it (20270320090000_review_grade.sql) has not been applied.";
const MAX_OUTCOMES = 30;
const line = (s: unknown, max: number) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const text = (s: unknown, max: number) => String(s ?? "").trim().slice(0, max);
const intOrNull = (v: unknown, max: number) => { if (v === null || v === undefined || v === "") return null; const n = Number(v); return Number.isInteger(n) && n >= 0 && n <= max ? n : undefined; };

/** Adds outcomes by name, skipping names already there. */
export async function addGradeOutcomes(studyId: string, names: string[]): Promise<{ ok: true; outcomes: GradeOutcome[] } | { ok: false; error: string }> {
  if (!isUuid(studyId) || !Array.isArray(names)) return { ok: false, error: "Invalid request." };
  const clean = [...new Set(names.map((n) => line(n, 300)).filter(Boolean))];
  if (!clean.length) return { ok: false, error: "Name the outcome." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  const { data: have, error } = await a.supabase.from("review_grade_outcomes").select("name, display_order").eq("study_id", studyId);
  if (error) return { ok: false, error: NOT_READY };
  const taken = new Set((have ?? []).map((r) => String(r.name).toLowerCase()));
  const fresh = clean.filter((n) => !taken.has(n.toLowerCase()));
  if (!fresh.length) return { ok: false, error: "Those outcomes are already listed." };
  if ((have ?? []).length + fresh.length > MAX_OUTCOMES) return { ok: false, error: `A review can rate at most ${MAX_OUTCOMES} outcomes.` };
  const start = Math.max(0, ...(have ?? []).map((r) => Number(r.display_order) || 0)) + 1;
  const { data, error: e2 } = await a.supabase.from("review_grade_outcomes")
    .insert(fresh.map((name, i) => ({ study_id: studyId, name, display_order: start + i, updated_by: a.userId }))).select(GRADE_COLUMNS);
  if (e2) return { ok: false, error: "Could not add the outcome. Try again." };
  revalidatePath(`/studies/${studyId}/certainty`);
  return { ok: true, outcomes: ((data ?? []) as GradeRow[]).map(gradeOutcome) };
}

/** Saves one outcome's judgements and numbers. */
export async function saveGradeOutcome(studyId: string, o: GradeOutcome): Promise<{ ok: true; outcome: GradeOutcome } | { ok: false; error: string }> {
  if (!isUuid(studyId) || !o || !isUuid(o.id) || (o.analysisId !== null && !isUuid(o.analysisId))) return { ok: false, error: "Invalid request." };
  const name = line(o.name, 300);
  if (!name) return { ok: false, error: "Name the outcome." };
  if (!["critical", "important", "limited"].includes(o.importance) || !["high", "low"].includes(o.start)) return { ok: false, error: "Invalid request." };
  const participants = intOrNull(o.participants, 100_000_000), studies = intOrNull(o.studies, 100_000);
  if (participants === undefined || studies === undefined) return { ok: false, error: "Participants and studies must be whole numbers." };
  const risk = o.assumedRisk === null || (o.assumedRisk as unknown) === "" ? null : Number(o.assumedRisk);
  if (risk !== null && !(Number.isFinite(risk) && risk >= 0 && risk <= 1000)) return { ok: false, error: "The comparator risk is per 1000, so between 0 and 1000." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  if (o.analysisId) {
    const { data: an } = await a.supabase.from("ds_analyses").select("id").eq("id", o.analysisId).eq("study_id", studyId).eq("method", "meta_analysis").maybeSingle();
    if (!an) return { ok: false, error: "That analysis is not a saved meta-analysis of this project." };
  }
  const { data, error } = await a.supabase.from("review_grade_outcomes").update({
    name, importance: o.importance, start: o.start, domains: cleanDomains(o.domains), upgrades: cleanUpgrades(o.upgrades), analysis_id: o.analysisId,
    assumed_risk: risk, participants, studies, effect_note: text(o.effectNote, 1000), comments: text(o.comments, 2000), updated_by: a.userId, updated_at: new Date().toISOString(),
  }).eq("id", o.id).eq("study_id", studyId).select(GRADE_COLUMNS).maybeSingle();
  if (error) return { ok: false, error: error.code === "42P01" ? NOT_READY : "Could not save. Try again." };
  if (!data) return { ok: false, error: "That outcome is no longer there." };
  revalidatePath(`/studies/${studyId}/certainty`);
  return { ok: true, outcome: gradeOutcome(data as GradeRow) };
}

export async function deleteGradeOutcome(studyId: string, id: string): Promise<{ ok: boolean; error?: string }> {
  if (!isUuid(studyId) || !isUuid(id)) return { ok: false, error: "Invalid request." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  const { error } = await a.supabase.from("review_grade_outcomes").delete().eq("id", id).eq("study_id", studyId);
  if (error) return { ok: false, error: "Could not delete. Try again." };
  revalidatePath(`/studies/${studyId}/certainty`);
  return { ok: true };
}

/** One of the review's report tables, built from the review as it is now (for Writing and for downloads). */
export async function getReviewTable(studyId: string, id: ReviewTableId): Promise<{ table?: ReviewTable; error?: string }> {
  if (!isUuid(studyId) || !["included", "excluded", "sof"].includes(id)) return { error: "Unknown table." };
  const a = await requireProject(studyId, "read");
  if (!a.ok) return { error: a.error };
  try { return { table: await reviewTable(a.supabase, studyId, id) }; } catch { return { error: "Could not build the table. Try again." }; }
}
