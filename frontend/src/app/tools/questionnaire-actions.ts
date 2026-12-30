"use server";

import { revalidatePath } from "next/cache";
import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";
import { DEFINITION_VERSION, MAX_QUESTION_ROWS, QROW_KEYS, buildQuestionnaire, definitionInputs, languageLabel, normalizeRows, questionVariables, type QRow, type QuestionnaireDefinition } from "@/lib/builders/questionnaire";
import { parseRows } from "@/lib/tools/builders-design";
import { applyToolAction } from "./actions";
import { questionnaireTarget, type LinkVersion } from "@/lib/protocol/questionnaire-link";

// Questionnaires saved to a project from the Questionnaire Builder. Every save is a new version (see
// supabase/migrations/20261229090000_study_questionnaires.sql); members read them and owners and editors save, as for other
// project data. The stored definition is the builder's own inputs, so opening a version restores exactly what was saved.

export type SavedQuestionnaire = { id: string; title: string; latestVersion: number; updatedAt: string };

const MAX_DEFINITION_CHARS = 350_000;

export async function listProjectQuestionnaires(studyId: string): Promise<{ items?: SavedQuestionnaire[]; canWrite?: boolean; error?: string }> {
  const access = await requireProject(studyId, "read");
  if (!access.ok) return { error: access.error };
  const { data, error } = await access.supabase
    .from("study_questionnaires")
    .select("id, title, updated_at, study_questionnaire_versions(version_number)")
    .eq("study_id", studyId)
    .order("updated_at", { ascending: false })
    .limit(50);
  if (error) return { error: error.message };
  const items = (data ?? []).map((q) => ({
    id: q.id as string, title: q.title as string, updatedAt: q.updated_at as string,
    latestVersion: Math.max(0, ...((q.study_questionnaire_versions as { version_number: number }[] | null) ?? []).map((v) => v.version_number)),
  }));
  return { items, canWrite: access.canWrite };
}

/** The latest version of a saved questionnaire as tool inputs. */
export async function openProjectQuestionnaire(studyId: string, questionnaireId: string): Promise<{ inputs?: { title: string; lang2: string; rows: string }; version?: number; error?: string }> {
  if (!isUuid(questionnaireId)) return { error: "That questionnaire was not found." };
  const access = await requireProject(studyId, "read");
  if (!access.ok) return { error: access.error };
  const { data, error } = await access.supabase
    .from("study_questionnaire_versions")
    .select("version_number, definition")
    .eq("study_id", studyId)
    .eq("questionnaire_id", questionnaireId)
    .order("version_number", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) return { error: error.message };
  if (!data) return { error: "That questionnaire was not found." };
  return { inputs: definitionInputs(data.definition), version: data.version_number as number };
}

/**
 * Saves the builder's inputs as a new version: in an existing questionnaire, or a new one when questionnaireId is empty. The
 * questionnaire must build without errors. It is linked to the project's latest protocol version and its variable names are
 * recorded; with addVariables the questions missing from the protocol's variables are added (existing ones are never changed).
 */
export async function saveProjectQuestionnaire(input: { studyId: string; questionnaireId: string | null; title: string; lang2: string; rows: string; note?: string; addVariables: boolean }): Promise<{ message?: string; questionnaireId?: string; version?: number; error?: string }> {
  const { studyId } = input;
  if (input.questionnaireId && !isUuid(input.questionnaireId)) return { error: "That questionnaire was not found." };
  const access = await requireProject(studyId, "write");
  if (!access.ok) return { error: access.error };
  if (typeof input.rows !== "string" || input.rows.length > MAX_DEFINITION_CHARS) return { error: "This questionnaire is too large to save." };
  const parsed = parseRows<QRow>(input.rows, QROW_KEYS, MAX_QUESTION_ROWS);
  if (typeof parsed === "string") return { error: parsed };
  const built = buildQuestionnaire(parsed);
  if (!built.ok) return { error: `Fix this before saving: ${built.error}` };
  const normal = normalizeRows(parsed);
  if (!normal.ok) return { error: normal.error };
  // Only filled-in keys are stored, to keep versions small.
  const rows = normal.rows.filter((r) => r.text.trim()).map((r) => Object.fromEntries(Object.entries(r).filter(([, v]) => typeof v === "string" && v !== "")) as QRow);
  const title = (input.title ?? "").trim().slice(0, 200) || "Questionnaire";
  const language = languageLabel(input.lang2);
  const definition: QuestionnaireDefinition = { v: DEFINITION_VERSION, title, language, rows };
  const slugs = built.questions.flatMap(questionVariables).map((v) => v.variable);

  const { supabase } = access;
  // Variables are added to the newest (editable) version; the questionnaire is tied to the protocol in force, the locked version
  // when there is one (reorganisation plan, PR 17), so data collection follows the approved protocol.
  const { data: versions } = await supabase.from("protocol_versions").select("id, version_number, status").eq("study_id", studyId).in("status", ["draft", "registered"]).order("version_number", { ascending: false });
  const pv = versions?.[0] ?? null;
  const tieTo = questionnaireTarget((versions ?? []) as LinkVersion[]);
  const { data, error } = await supabase.rpc("save_study_questionnaire", {
    p_study: studyId, p_questionnaire: input.questionnaireId || null, p_title: title, p_definition: definition,
    p_question_count: built.questions.filter((q) => q.n).length, p_protocol_version: tieTo?.id ?? null, p_variable_slugs: slugs, p_note: (input.note ?? "").slice(0, 500),
  });
  if (error) return { error: error.message };
  const saved = data as { questionnaire_id: string; version_number: number };

  let variables = "";
  if (pv?.id) {
    if (input.addVariables) {
      const res = await applyToolAction(studyId, "questionnaire-builder", { title, lang2: language, rows: JSON.stringify(rows) }, 0);
      variables = res.error ? ` The variables were not added: ${res.error}` : ` ${res.message ?? ""}`;
    }
    const { data: have } = await supabase.from("protocol_variables").select("variable_slug").eq("protocol_version_id", pv.id);
    const inProtocol = new Set((have ?? []).map((v) => v.variable_slug as string));
    const covered = slugs.filter((s) => inProtocol.has(s)).length;
    variables += ` ${covered} of ${slugs.length} questionnaire variables are in the protocol.`;
  } else {
    variables = " The project has no protocol version yet, so no variables were linked.";
  }
  revalidatePath(`/studies/${studyId}/outputs`);
  revalidatePath(`/studies/${studyId}/questionnaires`);
  return { message: `Saved as version ${saved.version_number} of "${title}".${variables}`.replace(/\s+/g, " ").trim(), questionnaireId: saved.questionnaire_id, version: saved.version_number };
}
