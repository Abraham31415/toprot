import type { SupabaseClient } from "@supabase/supabase-js";
import { CHECKLISTS } from "@/lib/checklists/data";
import { citedIds, type Doc } from "@/lib/writing/doc";
import { linkedAnalysisIds } from "@/lib/writing/linked-table";
import type { ConsistencyInput, DatasetInfo, ProtocolVar } from "./report";

// Gathers the consistency report's inputs with the reader's own database client, so row level security decides what is compared.

type Row = Record<string, unknown>;

export async function loadConsistencyInput(db: SupabaseClient, studyId: string): Promise<ConsistencyInput> {
  const [{ data: pv }, { data: dsets }, { data: an }, { data: ms }, { data: refs }, { data: linked }, { data: marks }, { data: maps }] = await Promise.all([
    db.from("protocol_versions").select("id, version_number, status, study_design, calculated_sample_size, significance_level, statistical_methods, primary_analysis")
      .eq("study_id", studyId).order("version_number", { ascending: false }).limit(1).maybeSingle(),
    db.from("ds_datasets").select("id, name, current_version_id").eq("study_id", studyId).is("deleted_at", null),
    db.from("ds_analyses").select("id, method, config, dataset_id").eq("study_id", studyId).eq("status", "completed").limit(2000),
    db.from("manuscripts").select("id, title, content").eq("study_id", studyId).limit(100),
    db.from("study_references").select("id").eq("study_id", studyId),
    db.rpc("study_linked_references", { p_study: studyId }),
    db.from("reporting_checklist_items").select("checklist, item_key, status").eq("study_id", studyId),
    db.from("ds_variable_mappings").select("variable_slug, dataset_id, column_name").eq("study_id", studyId),
  ]);

  let variables: ProtocolVar[] = [];
  if (pv) {
    const { data: vars } = await db.from("protocol_variables").select("variable_name, variable_slug, variable_type, role").eq("protocol_version_id", pv.id as string);
    variables = ((vars ?? []) as Row[]).map((v) => ({ name: String(v.variable_name), slug: String(v.variable_slug), type: v.variable_type as ProtocolVar["type"], role: String(v.role) }));
  }

  const currentIds = ((dsets ?? []) as Row[]).map((d) => d.current_version_id).filter((x): x is string => typeof x === "string");
  const { data: versions } = currentIds.length ? await db.from("ds_versions").select("id, n_rows, variables").in("id", currentIds) : { data: [] as Row[] };
  const vById = new Map(((versions ?? []) as Row[]).map((v) => [v.id as string, v]));
  const datasets: DatasetInfo[] = ((dsets ?? []) as Row[]).filter((d) => vById.has(d.current_version_id as string)).map((d) => {
    const v = vById.get(d.current_version_id as string)!;
    const vars = Array.isArray(v.variables) ? (v.variables as Row[]) : [];
    return { id: d.id as string, name: String(d.name), rows: Number(v.n_rows), variables: vars.map((x) => ({ name: String(x.name), type: (x.type === "numeric" || x.type === "date" ? x.type : "string") as DatasetInfo["variables"][number]["type"] })) };
  });

  const counts = new Map<string, { reported: number; notApplicable: number; unsure: number }>();
  for (const m of (marks ?? []) as Row[]) {
    const c = counts.get(m.checklist as string) ?? { reported: 0, notApplicable: 0, unsure: 0 };
    if (m.status === "reported") c.reported++; else if (m.status === "not_applicable") c.notApplicable++; else if (m.status === "unsure") c.unsure++;
    counts.set(m.checklist as string, c);
  }

  return {
    studyId,
    protocol: pv ? {
      version: Number(pv.version_number), status: String(pv.status), design: (pv.study_design as string | null) ?? null,
      sampleSize: pv.calculated_sample_size == null ? null : Number(pv.calculated_sample_size), significance: pv.significance_level == null ? null : Number(pv.significance_level),
      statisticalMethods: (pv.statistical_methods as string | null) ?? null, primaryAnalysis: (pv.primary_analysis as string | null) ?? null, variables,
    } : null,
    datasets,
    analyses: ((an ?? []) as Row[]).map((a) => {
      const conf = Number((a.config as Row | null)?.conf);
      return { method: String(a.method), conf: Number.isFinite(conf) && conf > 0 && conf < 1 ? conf : null, dataset: String(a.dataset_id) };
    }),
    manuscripts: ((ms ?? []) as Row[]).map((m) => ({ id: m.id as string, title: String(m.title), citedIds: citedIds(m.content as Doc), linkedAnalysisIds: linkedAnalysisIds(m.content as Doc) })),
    analysisIds: ((an ?? []) as Row[]).map((a) => String(a.id)),
    referenceIds: [...((refs ?? []) as Row[]).map((r) => r.id as string), ...(((linked ?? []) as Row[]).map((r) => r.link_id as string))],
    mappings: ((maps ?? []) as Row[]).map((m) => ({ slug: String(m.variable_slug), datasetId: String(m.dataset_id), column: String(m.column_name) })),
    checklists: CHECKLISTS.filter((c) => counts.has(c.id)).map((c) => ({ id: c.id, name: c.name, total: c.items.length, ...counts.get(c.id)! })),
  };
}
