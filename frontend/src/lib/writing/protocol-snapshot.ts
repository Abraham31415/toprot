import type { createClient } from "@/lib/supabase/server";
import type { ProtocolSnapshot } from "./protocol-blocks";
import { questionnaireAppendices, type QuestionnaireVersionRow } from "@/lib/package/questionnaires";

type Client = Awaited<ReturnType<typeof createClient>>;

/**
 * The fields of the study's current protocol (the newest draft or registered version) that protocol blocks are worded from,
 * with its objectives and variables. Server only. The caller checks project access first (requireProject); row level security
 * applies as well. Returns null when the study has no protocol yet.
 */
const FIELDS = `id, version_number, study_title, principal_investigator_name, research_question, study_design, site, setting, anticipated_start_date, anticipated_end_date, target_population,
  inclusion_criteria, exclusion_criteria, calculated_sample_size, sample_size_method, data_collection_methods, data_sources, data_management_plan,
  statistical_methods, primary_analysis, significance_level, analysis_software, ethical_approval_body, consent_process, risks_and_benefits, confidentiality_plan`;

export async function loadProtocolSnapshot(supabase: Client, studyId: string): Promise<ProtocolSnapshot | null> {
  const latest = (fields: string) => supabase.from("protocol_versions").select(fields)
    .eq("study_id", studyId).in("status", ["draft", "registered"]).order("version_number", { ascending: false }).limit(1).maybeSingle();
  // Columns added by later migrations, oldest first, each read only once it exists: the newest are dropped until a read works.
  const OPTIONAL = [
    "design_details", // 20270101090000
    "background, scope", // 20270109090000
    "analysis_plan", // 20270110090000
    "sites", // 20270112090000
    "objective_sample_sizes", // 20270113090000
    "conceptual_framework", // 20270115090000
  ];
  let v: unknown = null;
  for (let n = OPTIONAL.length; n >= 0; n--) {
    const r = await latest([FIELDS, ...OPTIONAL.slice(0, n)].join(", "));
    if (!r.error) { v = r.data; break; }
  }
  if (!v) return null;
  const [{ data: objectives }, { data: variables }, { data: qv }] = await Promise.all([
    // Every column, so each objective's research question comes along once its migration is applied, and nothing breaks before.
    supabase.from("protocol_objectives").select("*").eq("protocol_version_id", (v as unknown as { id: string }).id).order("display_order"),
    supabase.from("protocol_variables").select("variable_name, variable_type, role, unit, measurement_timepoint, description").eq("protocol_version_id", (v as unknown as { id: string }).id).order("display_order"),
    // The saved questionnaires, for the protocol's appendix.
    supabase.from("study_questionnaire_versions").select("questionnaire_id, title, version_number, definition, created_at").eq("study_id", studyId).order("created_at", { ascending: false }).limit(200),
  ]);
  const { id: _id, version_number, ...fields } = v as unknown as Record<string, unknown> & { id: string; version_number: number };
  void _id;
  return {
    ...(fields as Omit<ProtocolSnapshot, "version" | "objectives" | "variables">),
    version: version_number,
    objectives: ((objectives ?? []) as NonNullable<ProtocolSnapshot["objectives"]>).map((o) => ({
      objective_type: o.objective_type, description: o.description, research_question: o.research_question ?? null, ref: o.ref ?? null,
    })),
    variables: (variables ?? []) as ProtocolSnapshot["variables"],
    questionnaires: questionnaireAppendices((qv ?? []) as QuestionnaireVersionRow[]),
  };
}
