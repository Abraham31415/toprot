// Server-only: the analysis log of one dataset, read with the service role after the caller's project role has been checked, and the
// suggestions AI steps make for each other. Without the ds_suggestions table (its SQL not run yet) the log has no suggestions and
// saving one says so; everything else works.

import { createAdminClient } from "@/lib/supabase/admin";
import { buildLog, logText, type CheckedSuggestion, type LogAnalysis, type LogEntry, type LogVersion, type Suggestion } from "./log";

const MAX_ANALYSES = 200;

export async function loadSuggestions(studyId: string, datasetId: string): Promise<Suggestion[]> {
  const { data, error } = await createAdminClient().from("ds_suggestions")
    .select("id, analysis_id, from_step, to_step, title, why, method, params, request, status, created_at")
    .eq("study_id", studyId).eq("dataset_id", datasetId).order("created_at", { ascending: false }).limit(100);
  return error ? [] : ((data ?? []) as Suggestion[]);
}

export async function loadLog(studyId: string, datasetId: string): Promise<{ entries: LogEntry[]; text: string }> {
  const db = createAdminClient();
  const [versions, analyses, suggestions] = await Promise.all([
    db.from("ds_versions").select("id, version_no, created_at, change_description, operations").eq("study_id", studyId).eq("dataset_id", datasetId).order("version_no"),
    db.from("ds_analyses").select("id, title, method, created_at, version_id, config, status, why:result->>why, assumptions:result->assumptions").eq("study_id", studyId).eq("dataset_id", datasetId)
      .eq("status", "completed").order("created_at", { ascending: false }).limit(MAX_ANALYSES),
    loadSuggestions(studyId, datasetId),
  ]);
  // A factors table or model states its events per coefficient among its checks; the log carries it so a too-large model is seen.
  const runs = ((analyses.data ?? []) as (Omit<LogAnalysis, "result"> & { why: string | null; assumptions: { name?: string; detail?: string }[] | null })[]).map(({ assumptions, why, ...a }) => ({
    ...a, result: { why: why ?? undefined, modelCheck: (Array.isArray(assumptions) ? assumptions : []).find((x) => /per variable/i.test(x?.name ?? ""))?.detail },
  }));
  const entries = buildLog((versions.data ?? []) as LogVersion[], runs, suggestions);
  return { entries, text: logText(entries) };
}

/** Saves a suggestion for the step it is meant for, where it waits for the person. Returns its id, or null when it could not be saved. */
export async function saveSuggestion(s: CheckedSuggestion, where: { studyId: string; datasetId: string; analysisId: string | null; from: Suggestion["from_step"]; userId: string }): Promise<string | null> {
  const { data, error } = await createAdminClient().from("ds_suggestions").insert({
    study_id: where.studyId, dataset_id: where.datasetId, analysis_id: where.analysisId, from_step: where.from, to_step: s.to,
    title: s.title, why: s.why, created_by: where.userId,
    ...(s.to === "analyse" ? { method: s.method, params: s.params } : { request: s.request }),
  }).select("id").single();
  return error || !data ? null : (data.id as string);
}
