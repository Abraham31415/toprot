import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { StudyNav } from "@/components/study-nav";
import { DataStudio, type VersionListItem } from "@/components/datastudio/studio";
import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";
import type { SavedAnalysis } from "../actions";
import { objectiveLabels } from "@/lib/protocol/options";
import { questionsOf } from "@/lib/data-collection/entry";
import { skipChecks } from "@/lib/data-collection/to-dataset";
import { cleanRules } from "@/lib/datastudio/checks";
import { cleanAnalysisPlan, objectiveOptions, type LinkableObjective } from "@/lib/protocol/objective-links";
import { cleanFrontMatter } from "@/lib/protocol/front-matter";

export const metadata = { title: "Data Studio" };
// Analyses run as server actions from this page; the heaviest (resampling, multiple imputation) are budgeted to finish well inside this.
export const maxDuration = 60;

export default async function DatasetPage({ params }: { params: Promise<{ id: string; datasetId: string }> }) {
  const { id, datasetId } = await params;
  if (!isUuid(datasetId)) notFound();
  const a = await requireProject(id, "read");
  if (!a.ok) { if (a.status === 401) redirect("/login"); notFound(); }
  const db = a.supabase;
  const [{ data: ds }, { data: all }, { data: versions }, { data: analyses }, { data: protocol }] = await Promise.all([
    // "*" so the checks column comes along once its update is applied, and nothing breaks before.
    db.from("ds_datasets").select("*").eq("id", datasetId).eq("study_id", id).is("deleted_at", null).maybeSingle(),
    db.from("ds_datasets").select("id, name").eq("study_id", id).is("deleted_at", null).order("name"),
    db.from("ds_versions").select("id, version_no, change_description, created_at, n_rows, n_cols, checksum, operations, created_by").eq("dataset_id", datasetId).order("version_no", { ascending: false }),
    // Every column, so objective_ref comes along once its migration is applied, and nothing breaks before.
    db.from("ds_analyses").select("*").eq("dataset_id", datasetId).order("created_at", { ascending: false }).limit(100),
    db.from("protocol_versions").select("id, study_design, analysis_plan, front_matter").eq("study_id", id).in("status", ["draft", "registered"]).order("version_number", { ascending: false }).limit(1).maybeSingle(),
  ]);
  // The current protocol's objectives, which a saved result can be linked to. Before the research questions migration they have
  // no ref, so the list is empty and the link control stays hidden.
  const [{ data: objectiveRows }, { data: variableRows }, { data: mappingRows }] = await Promise.all([
    protocol ? db.from("protocol_objectives").select("*").eq("protocol_version_id", protocol.id).order("display_order") : Promise.resolve({ data: [] }),
    protocol ? db.from("protocol_variables").select("variable_slug, variable_name, variable_type, role, unit, description").eq("protocol_version_id", protocol.id).order("display_order") : Promise.resolve({ data: [] }),
    db.from("ds_variable_mappings").select("variable_slug, column_name, dataset_id").eq("study_id", id),
  ]);
  type VarRow = { variable_slug: string; variable_name: string; variable_type: string; role: string; unit: string | null; description: string | null };
  type MapRow = { variable_slug: string; column_name: string; dataset_id: string };
  const allMaps = (mappingRows ?? []) as MapRow[];
  const thisMaps = allMaps.filter((m) => m.dataset_id === datasetId);
  // Round labels of the forms behind the project's datasets, so rounds can be combined by name. "*" so this works before the update.
  const { data: formRows } = await db.from("dc_forms").select("*").eq("study_id", id);
  // A form's skip logic, as suggested checks: each question answered only when the question before it asks for it.
  const form = ((formRows ?? []) as { dataset_id: string | null; questionnaire_version_id: string }[]).find((f) => f.dataset_id === datasetId);
  const { data: qv } = form ? await db.from("study_questionnaire_versions").select("definition").eq("id", form.questionnaire_version_id).maybeSingle() : { data: null };
  const questions = qv ? questionsOf(qv.definition) : null;
  const skips = questions ? skipChecks(questions) : [];
  const rounds = Object.fromEntries(((formRows ?? []) as { dataset_id: string | null; round_label?: string | null }[]).filter((f) => f.dataset_id && f.round_label).map((f) => [f.dataset_id!, f.round_label!]));
  // The protocol's planned analyses, so Data Studio can list them by objective and run each with its variables filled in.
  const plan = {
    rows: cleanAnalysisPlan((protocol as { analysis_plan?: unknown } | null)?.analysis_plan),
    variableNames: Object.fromEntries(((variableRows ?? []) as VarRow[]).map((v) => [v.variable_slug, v.variable_name])),
    mappings: thisMaps.map((m) => ({ slug: m.variable_slug, column: m.column_name })),
  };
  // The protocol's variables with their roles, linked to this dataset's columns or to another dataset, for the Variables view and
  // for filling analysis forms from the outcome and exposure.
  const protocolVars = {
    vars: ((variableRows ?? []) as VarRow[]).map((v) => ({ slug: v.variable_slug, name: v.variable_name, type: v.variable_type, role: v.role, unit: v.unit, description: v.description })),
    links: plan.mappings,
    elsewhere: Object.fromEntries(allMaps.filter((m) => m.dataset_id !== datasetId).map((m) => [m.variable_slug, (all ?? []).find((d) => d.id === m.dataset_id)?.name ?? "another dataset"])),
    // The operational definitions, so Prepare with AI can make the groups they set.
    definitions: cleanFrontMatter((protocol as { front_matter?: unknown } | null)?.front_matter).definitions ?? [],
  };
  const objectives = objectiveOptions((objectiveRows ?? []) as LinkableObjective[], objectiveLabels(protocol?.study_design ?? ""));
  if (!ds) notFound();
  const ids = [...new Set((versions ?? []).map((v) => v.created_by).filter(Boolean))] as string[];
  const { data: people } = ids.length ? await db.from("profiles").select("id, full_name").in("id", ids) : { data: [] };
  const nameOf = new Map((people ?? []).map((p) => [p.id as string, p.full_name as string]));
  const list: VersionListItem[] = (versions ?? []).map((v) => ({ ...v, creator: v.created_by ? nameOf.get(v.created_by) ?? null : null })) as unknown as VersionListItem[];
  return (
    <div className="min-h-screen bg-paper">
      <main className="px-4 py-8 sm:px-6">
        <StudyNav studyId={id} active="data" />
        <p className="mb-3 text-sm"><Link href={`/studies/${id}/data`} className="text-primary hover:underline">All datasets</Link> / <span className="text-ink">{ds.name}</span> · <Link href={`/studies/${id}/data/${datasetId}/lineage`} className="text-primary hover:underline">Compare, validate and lineage</Link></p>
        <DataStudio studyId={id} datasetId={datasetId} datasetName={ds.name} datasets={(all ?? []) as { id: string; name: string }[]} versions={list}
          canWrite={a.canWrite} isOwner={a.isOwner} initialAnalyses={(analyses ?? []) as SavedAnalysis[]} objectives={objectives} plan={plan} rounds={rounds} protocolVars={protocolVars}
          checks={{ rules: cleanRules((ds as { checks?: unknown }).checks), skips }} />
        <p className="type-caption mt-4 lg:hidden">Everything here works on a phone. Wide tables and charts are easier to read on a larger screen.</p>
      </main>
    </div>
  );
}
