import type { SupabaseClient } from "@supabase/supabase-js";
import type { TraceInput } from "./trace";

type Row = Record<string, unknown>;

/** The trace view's inputs (PR 24), read with the reader's own client so row level security decides what is shown. */
export async function loadTraceInput(db: SupabaseClient, studyId: string): Promise<TraceInput | null> {
  const { data: pv } = await db.from("protocol_versions").select("*").eq("study_id", studyId).in("status", ["draft", "registered"]).order("version_number", { ascending: false }).limit(1).maybeSingle();
  if (!pv) return null;
  const [{ data: objs }, { data: vars }, { data: qvs }, { data: dsets }, { data: maps }, { data: an }] = await Promise.all([
    db.from("protocol_objectives").select("*").eq("protocol_version_id", pv.id as string).order("display_order"),
    db.from("protocol_variables").select("*").eq("protocol_version_id", pv.id as string),
    db.from("study_questionnaire_versions").select("questionnaire_id, version_number, title, variable_slugs").eq("study_id", studyId).limit(2000),
    db.from("ds_datasets").select("id, name, current_version_id").eq("study_id", studyId).is("deleted_at", null),
    db.from("ds_variable_mappings").select("variable_slug, dataset_id, column_name").eq("study_id", studyId),
    db.from("ds_analyses").select("*").eq("study_id", studyId).eq("status", "completed").limit(2000),
  ]);
  const latest = new Map<string, Row>();
  for (const q of (qvs ?? []) as Row[]) {
    const have = latest.get(q.questionnaire_id as string);
    if (!have || Number(q.version_number) > Number(have.version_number)) latest.set(q.questionnaire_id as string, q);
  }
  const currentIds = ((dsets ?? []) as Row[]).map((d) => d.current_version_id).filter((x): x is string => typeof x === "string");
  const { data: versions } = currentIds.length ? await db.from("ds_versions").select("id, variables").in("id", currentIds) : { data: [] as Row[] };
  const colsOf = new Map(((versions ?? []) as Row[]).map((v) => [v.id as string, Array.isArray(v.variables) ? (v.variables as Row[]).map((x) => String(x.name)) : []]));
  return {
    objectives: ((objs ?? []) as Row[]).map((o) => ({ ref: (o.ref as string | null) ?? null, objective_type: o.objective_type as "primary" | "secondary", description: String(o.description ?? ""), research_question: (o.research_question as string | null) ?? null })),
    variables: ((vars ?? []) as Row[]).map((v) => ({ name: String(v.variable_name), slug: String(v.variable_slug), role: String(v.role), objectiveRefs: Array.isArray(v.objective_refs) ? (v.objective_refs as string[]) : [] })),
    questionnaires: [...latest.values()].map((q) => ({ title: String(q.title), slugs: Array.isArray(q.variable_slugs) ? (q.variable_slugs as string[]) : [] })),
    datasets: ((dsets ?? []) as Row[]).filter((d) => colsOf.has(d.current_version_id as string)).map((d) => ({ id: d.id as string, name: String(d.name), columns: colsOf.get(d.current_version_id as string)! })),
    mappings: ((maps ?? []) as Row[]).map((m) => ({ slug: String(m.variable_slug), datasetId: String(m.dataset_id), column: String(m.column_name) })),
    analysisPlan: (pv as Row).analysis_plan,
    analyses: ((an ?? []) as Row[]).map((a) => ({ id: a.id as string, datasetId: a.dataset_id as string, title: String(a.title), objectiveRef: (a.objective_ref as string | null) ?? null })),
  };
}
