"use server";

import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import type { ObjectiveType, VariableRole, VariableType } from "@/lib/protocol/types";
import type { SampleSizeInput, SampleSizeResult } from "@/lib/protocol/sample-size";
import { runSampleSizeCalculation } from "@/lib/protocol/sample-size-engine";
import { cleanAnalysisPlan, cleanRefs, isRef } from "@/lib/protocol/objective-links";

export type SaveResult = { error?: string; savedAt?: number };

/**
 * Saves one section with compare-and-set: `base` is what the browser started from. If someone else changed one of these fields since,
 * nothing is written and the person is told, so a later save can never silently replace a colleague's text.
 */
export async function saveProtocolSection(
  versionId: string,
  studyId: string,
  patch: Record<string, unknown>,
  base: Record<string, unknown> = {},
): Promise<SaveResult & { conflict?: boolean }> {
  const supabase = await createClient();
  // Planned analyses are stored as a JSON list; only known keys go in, whatever the browser sent.
  if ("analysis_plan" in patch) patch = { ...patch, analysis_plan: cleanAnalysisPlan(patch.analysis_plan) };
  const { data, error } = await supabase.rpc("save_protocol_section", { p_version: versionId, p_base: base, p_patch: patch });

  if (error) {
    if (error.message.includes("version_locked")) return { error: "This version is locked, so it can no longer be edited." };
    if (error.message.includes("not_allowed") || error.message.includes("version_not_found")) return { error: "You do not have permission to edit this protocol." };
    if (error.message.includes("invalid_field")) return { error: "This section cannot be saved yet: the database update for it has not been applied. Your text is kept here." };
    return { error: error.message };
  }
  const r = data as { ok: boolean; updated_by?: string | null; conflicts?: Record<string, unknown> };
  if (!r.ok) {
    const who = r.updated_by ? r.updated_by : "someone else";
    return { conflict: true, error: `${who} changed this section while you were editing. Your text is kept here and was not saved. Reload the page to see their version, then re-apply your changes.` };
  }

  revalidatePath(`/studies/${studyId}/protocol`);
  return { savedAt: Date.now() };
}

export async function saveObjectives(
  versionId: string,
  studyId: string,
  objectives: { objective_type: ObjectiveType; description: string; ref?: string | null; research_question?: string | null }[],
): Promise<SaveResult> {
  const supabase = await createClient();

  // ref keeps each objective's links across saves; a missing or repeated one is given a new ref by the database.
  const seen = new Set<string>();
  const rows = objectives
    .filter((o) => o.description.trim())
    .map((o) => {
      const ref = isRef(o.ref) && !seen.has(o.ref) ? o.ref : null;
      if (ref) seen.add(ref);
      return {
        objective_type: o.objective_type,
        description: o.description.trim(),
        ref,
        research_question: o.objective_type === "secondary" ? (o.research_question ?? "").trim().slice(0, 4000) || null : null,
      };
    });

  // Delete + insert happen in one transaction inside the function, so a failure leaves the
  // existing objectives untouched. display_order is taken from array position.
  const { error } = await supabase.rpc("replace_protocol_objectives", {
    version_id: versionId,
    rows,
  });
  if (error) return { error: error.message };

  revalidatePath(`/studies/${studyId}/protocol`);
  return { savedAt: Date.now() };
}

export type VariableInput = {
  variable_name: string;
  variable_slug: string;
  variable_type: VariableType;
  role: VariableRole;
  unit: string | null;
  value_labels: Record<string, string> | null;
  measurement_timepoint: string | null;
  description: string | null;
  /** Refs of the objectives this variable serves. */
  objective_refs?: string[];
  /** Its group in the conceptual framework, such as "Host factors". */
  variable_group?: string | null;
};

export async function saveVariables(
  versionId: string,
  studyId: string,
  variables: VariableInput[],
): Promise<SaveResult> {
  const supabase = await createClient();

  const rows = variables
    .filter((v) => v.variable_name.trim())
    .map((v) => ({
      variable_name: v.variable_name.trim(),
      variable_slug: v.variable_slug,
      variable_type: v.variable_type,
      role: v.role,
      unit: v.unit,
      value_labels: v.value_labels,
      measurement_timepoint: v.measurement_timepoint,
      description: v.description,
      objective_refs: cleanRefs(v.objective_refs),
      variable_group: (v.variable_group ?? "").replace(/\s+/g, " ").trim().slice(0, 80) || null,
    }));

  // Atomic replace: a duplicate slug or other failure rolls back the delete too.
  const { error } = await supabase.rpc("replace_protocol_variables", {
    version_id: versionId,
    rows,
  });
  if (error) return { error: error.message };

  revalidatePath(`/studies/${studyId}/protocol`);
  return { savedAt: Date.now() };
}

export type SampleSizeCalcResult = { error?: string; result?: SampleSizeResult };

export async function calculateSampleSize(
  versionId: string,
  studyId: string,
  input: SampleSizeInput,
): Promise<SampleSizeCalcResult> {
  const { error, result } = await runSampleSizeCalculation(input);
  if (error || !result) return { error };

  const supabase = await createClient();
  const { error: dbError } = await supabase
    .from("protocol_versions")
    .update({
      sample_size_inputs: input,
      calculated_sample_size: result.n_total,
      // formula_label/citation aren't dedicated columns; folded into this JSON blob
      // rather than migrating the schema for two extra display-only strings.
      stress_test_results: { ...result.stress_test, formula_label: result.formula_label, citation: result.citation },
    })
    .eq("id", versionId);

  if (dbError) return { error: dbError.message };

  revalidatePath(`/studies/${studyId}/protocol`);
  return { result };
}
