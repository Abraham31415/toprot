"use server";

// The analysis log and the suggestions waiting in each step. Reading needs read access to the project; opening or dismissing a
// suggestion needs write access. Opening one only marks it: the person still checks and runs the analysis, or presses Prepare, themselves.

import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";
import type { LogEntry, Suggestion } from "@/lib/datastudio/log";
import { loadLog, loadSuggestions } from "@/lib/datastudio/log-server";
import { createAdminClient } from "@/lib/supabase/admin";

type Res<T> = { ok: true; data: T } | { ok: false; error: string };

export async function analysisLog(studyId: string, datasetId: string): Promise<Res<{ entries: LogEntry[]; suggestions: Suggestion[] }>> {
  if (!isUuid(studyId) || !isUuid(datasetId)) return { ok: false, error: "Invalid request." };
  const a = await requireProject(studyId, "read");
  if (!a.ok) return { ok: false, error: a.error };
  const [{ entries }, suggestions] = await Promise.all([loadLog(studyId, datasetId), loadSuggestions(studyId, datasetId)]);
  return { ok: true, data: { entries, suggestions } };
}

export async function decideSuggestion(studyId: string, suggestionId: string, status: "opened" | "dismissed"): Promise<Res<null>> {
  if (!isUuid(studyId) || !isUuid(suggestionId) || (status !== "opened" && status !== "dismissed")) return { ok: false, error: "Invalid request." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  const { error } = await createAdminClient().from("ds_suggestions").update({ status, decided_at: new Date().toISOString() }).eq("id", suggestionId).eq("study_id", studyId);
  return error ? { ok: false, error: "The suggestion could not be updated." } : { ok: true, data: null };
}
