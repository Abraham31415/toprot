import type { createClient } from "@/lib/supabase/server";
import type { ProtocolSnapshot } from "./protocol-blocks";

type Client = Awaited<ReturnType<typeof createClient>>;

/**
 * The fields of the study's current protocol (the newest draft or registered version) that protocol blocks are worded from,
 * with its objectives and variables. Server only. The caller checks project access first (requireProject); row level security
 * applies as well. Returns null when the study has no protocol yet.
 */
export async function loadProtocolSnapshot(supabase: Client, studyId: string): Promise<ProtocolSnapshot | null> {
  const { data: v } = await supabase.from("protocol_versions")
    .select(`id, version_number, research_question, study_design, site, setting, anticipated_start_date, anticipated_end_date, target_population,
      inclusion_criteria, exclusion_criteria, calculated_sample_size, sample_size_method, data_collection_methods, data_sources, data_management_plan,
      statistical_methods, primary_analysis, significance_level, analysis_software, ethical_approval_body, consent_process, risks_and_benefits, confidentiality_plan`)
    .eq("study_id", studyId).in("status", ["draft", "registered"]).order("version_number", { ascending: false }).limit(1).maybeSingle();
  if (!v) return null;
  const [{ data: objectives }, { data: variables }] = await Promise.all([
    supabase.from("protocol_objectives").select("objective_type, description").eq("protocol_version_id", v.id).order("display_order"),
    supabase.from("protocol_variables").select("variable_name, variable_type, role, unit, measurement_timepoint, description").eq("protocol_version_id", v.id).order("display_order"),
  ]);
  const { id: _id, version_number, ...fields } = v as Record<string, unknown> & { id: string; version_number: number };
  void _id;
  return {
    ...(fields as Omit<ProtocolSnapshot, "version" | "objectives" | "variables">),
    version: version_number,
    objectives: (objectives ?? []) as ProtocolSnapshot["objectives"],
    variables: (variables ?? []) as ProtocolSnapshot["variables"],
  };
}
