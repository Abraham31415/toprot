import type { createClient } from "@/lib/supabase/server";
import type { ProtocolSnapshot } from "./protocol-blocks";
import { cleanBackground } from "@/lib/protocol/background";
import { figuresIn } from "@/lib/protocol/background-cites";
import { decodeCodes } from "@/lib/refs/model";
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

export type ReportBasis = "approved" | "registered" | "draft";
type Scope = "current" | ReportBasis;

export async function loadProtocolSnapshot(supabase: Client, studyId: string): Promise<ProtocolSnapshot | null> {
  return (await loadScoped(supabase, studyId, "current"))?.snapshot ?? null;
}

/**
 * The protocol a dissertation or report is written from (plan PR 43): the newest version marked REC-approved; until one is marked,
 * the newest locked (registered) version, as before; with neither, the newest draft. Says which, so the page can tell the person.
 */
export async function loadReportProtocol(supabase: Client, studyId: string): Promise<{ snapshot: ProtocolSnapshot; versionId: string; basis: ReportBasis } | null> {
  for (const basis of ["approved", "registered", "draft"] as const) {
    const r = await loadScoped(supabase, studyId, basis);
    if (r) return { ...r, basis };
  }
  return null;
}

async function loadScoped(supabase: Client, studyId: string, scope: Scope): Promise<{ snapshot: ProtocolSnapshot; versionId: string } | null> {
  const latest = (fields: string) => {
    let q = supabase.from("protocol_versions").select(fields).eq("study_id", studyId);
    q = scope === "current" ? q.in("status", ["draft", "registered"]) : scope === "draft" ? q.eq("status", "draft") : q.in("status", ["registered", "superseded"]);
    if (scope === "approved") q = q.not("rec_approved_on", "is", null);
    return q.order("version_number", { ascending: false }).limit(1).maybeSingle();
  };
  // Columns added by later migrations, oldest first, each read only once it exists: the newest are dropped until a read works.
  const OPTIONAL = [
    "design_details", // 20270101090000
    "background, scope", // 20270109090000
    "analysis_plan", // 20270110090000
    "sites", // 20270112090000
    "objective_sample_sizes", // 20270113090000
    "conceptual_framework", // 20270115090000
    "front_matter, study_limitations, dissemination_plan, budget, work_plan, extra_appendices", // 20270316090000
  ];
  let v: unknown = null;
  for (let n = OPTIONAL.length; n >= 0; n--) {
    const r = await latest([FIELDS, ...OPTIONAL.slice(0, n)].join(", "));
    // Before the REC approval migration there is no approved version to find.
    if (r.error && scope === "approved" && /rec_approved_on/.test(r.error.message)) return null;
    if (!r.error) { v = r.data; break; }
  }
  if (!v) return null;
  const [{ data: objectives }, { data: variables }, { data: qv }] = await Promise.all([
    // Every column, so each objective's research question comes along once its migration is applied, and nothing breaks before.
    supabase.from("protocol_objectives").select("*").eq("protocol_version_id", (v as unknown as { id: string }).id).order("display_order"),
    // Every column, so each variable's group comes along once its migration is applied, and nothing breaks before.
    supabase.from("protocol_variables").select("*").eq("protocol_version_id", (v as unknown as { id: string }).id).order("display_order"),
    // The saved questionnaires, for the protocol's appendix.
    supabase.from("study_questionnaire_versions").select("questionnaire_id, title, version_number, definition, created_at").eq("study_id", studyId).order("created_at", { ascending: false }).limit(200),
  ]);
  const { id: _id, version_number, ...fields } = v as unknown as Record<string, unknown> & { id: string; version_number: number };
  void _id;
  const snapshot: ProtocolSnapshot = {
    ...(fields as Omit<ProtocolSnapshot, "version" | "objectives" | "variables">),
    version: version_number,
    objectives: ((objectives ?? []) as NonNullable<ProtocolSnapshot["objectives"]>).map((o) => ({
      objective_type: o.objective_type, description: o.description, research_question: o.research_question ?? null, ref: o.ref ?? null,
    })),
    variables: (variables ?? []) as ProtocolSnapshot["variables"],
    questionnaires: questionnaireAppendices((qv ?? []) as QuestionnaireVersionRow[]),
    background_ref_figures: await refFigures(supabase, studyId, fields.background),
  };
  return { snapshot, versionId: (v as { id: string }).id };
}

/**
 * The figures in the title and abstract of each reference the Background cites. A part written before each sentence kept its own
 * references uses them to put a citation with the sentences that hold one of that paper's figures (lib/protocol/background-cites.ts).
 */
async function refFigures(supabase: Client, studyId: string, background: unknown): Promise<Record<string, string[]> | null> {
  const bg = cleanBackground(background);
  const ids = [...new Set(Object.values(bg.refs ?? {}).flat())].filter((id) => /^[0-9a-f-]{36}$/i.test(id)).slice(0, 200);
  if (!ids.length) return null;
  const { data, error } = await supabase.from("study_references").select("id, title, abstract").eq("study_id", studyId).in("id", ids);
  if (error || !data) return null;
  const out: Record<string, string[]> = {};
  for (const r of data as { id: string; title: string | null; abstract: string | null }[]) {
    const figs = figuresIn(decodeCodes(`${r.title ?? ""}\n${r.abstract ?? ""}`));
    if (figs.length) out[r.id] = figs.slice(0, 300);
  }
  return out;
}
