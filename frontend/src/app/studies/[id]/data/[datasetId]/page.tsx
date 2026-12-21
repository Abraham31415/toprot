import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { StudyNav } from "@/components/study-nav";
import { DataStudio, type VersionListItem } from "@/components/datastudio/studio";
import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";
import type { SavedAnalysis } from "../actions";
import { objectiveLabels } from "@/lib/protocol/options";
import { objectiveOptions, type LinkableObjective } from "@/lib/protocol/objective-links";

export const metadata = { title: "Data Studio" };

export default async function DatasetPage({ params }: { params: Promise<{ id: string; datasetId: string }> }) {
  const { id, datasetId } = await params;
  if (!isUuid(datasetId)) notFound();
  const a = await requireProject(id, "read");
  if (!a.ok) { if (a.status === 401) redirect("/login"); notFound(); }
  const db = a.supabase;
  const [{ data: ds }, { data: all }, { data: versions }, { data: analyses }, { data: protocol }] = await Promise.all([
    db.from("ds_datasets").select("id, name").eq("id", datasetId).eq("study_id", id).is("deleted_at", null).maybeSingle(),
    db.from("ds_datasets").select("id, name").eq("study_id", id).is("deleted_at", null).order("name"),
    db.from("ds_versions").select("id, version_no, change_description, created_at, n_rows, n_cols, checksum, operations, created_by").eq("dataset_id", datasetId).order("version_no", { ascending: false }),
    // Every column, so objective_ref comes along once its migration is applied, and nothing breaks before.
    db.from("ds_analyses").select("*").eq("dataset_id", datasetId).order("created_at", { ascending: false }).limit(100),
    db.from("protocol_versions").select("id, study_design").eq("study_id", id).in("status", ["draft", "registered"]).order("version_number", { ascending: false }).limit(1).maybeSingle(),
  ]);
  // The current protocol's objectives, which a saved result can be linked to. Before the research questions migration they have
  // no ref, so the list is empty and the link control stays hidden.
  const { data: objectiveRows } = protocol
    ? await db.from("protocol_objectives").select("*").eq("protocol_version_id", protocol.id).order("display_order")
    : { data: [] };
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
          canWrite={a.canWrite} isOwner={a.isOwner} initialAnalyses={(analyses ?? []) as SavedAnalysis[]} objectives={objectives} />
        <p className="type-caption mt-4 lg:hidden">Data Studio works best on a larger screen; on a phone you can browse data and results.</p>
      </main>
    </div>
  );
}
