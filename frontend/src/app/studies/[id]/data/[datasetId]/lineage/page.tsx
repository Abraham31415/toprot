import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { StudyNav } from "@/components/study-nav";
import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";
import { buildLineage, type LineageLink, type LineageVersion } from "@/lib/datastudio/lineage";
import { LineageView, type VersionOption } from "./lineage-view";

export const metadata = { title: "Dataset lineage" };

type Row = Record<string, unknown>;
const toVersion = (v: Row): LineageVersion => ({
  id: v.id as string, datasetId: v.dataset_id as string, versionNo: Number(v.version_no), parentId: (v.parent_version_id as string | null) ?? null,
  description: String(v.change_description ?? ""), createdAt: v.created_at as string, rows: Number(v.n_rows), cols: Number(v.n_cols),
});

export default async function LineagePage({ params }: { params: Promise<{ id: string; datasetId: string }> }) {
  const { id, datasetId } = await params;
  if (!isUuid(datasetId)) notFound();
  const a = await requireProject(id, "read");
  if (!a.ok) { if (a.status === 401) redirect("/login"); notFound(); }
  const db = a.supabase;
  const cols = "id, dataset_id, version_no, parent_version_id, change_description, created_at, n_rows, n_cols";
  const [{ data: ds }, { data: datasets }, { data: allVersions }, { data: links }] = await Promise.all([
    db.from("ds_datasets").select("id, name, current_version_id").eq("id", datasetId).eq("study_id", id).is("deleted_at", null).maybeSingle(),
    db.from("ds_datasets").select("id, name").eq("study_id", id).is("deleted_at", null).order("name"),
    db.from("ds_versions").select(cols).eq("study_id", id).order("version_no", { ascending: false }).limit(2000),
    db.from("ds_dataset_links").select("id, source_version_id, target_version_id, relation, note").eq("study_id", id).limit(2000),
  ]);
  if (!ds) notFound();
  const names = new Map((datasets ?? []).map((d) => [d.id as string, d.name as string]));
  const versions = ((allVersions ?? []) as Row[]).map(toVersion).filter((v) => names.has(v.datasetId));
  const own = versions.filter((v) => v.datasetId === datasetId);
  const ownIds = new Set(own.map((v) => v.id));
  const lineageLinks: LineageLink[] = ((links ?? []) as Row[])
    .map((l) => ({ id: l.id as string, sourceVersionId: l.source_version_id as string, targetVersionId: l.target_version_id as string, relation: l.relation as string, note: String(l.note ?? "") }))
    .filter((l) => ownIds.has(l.sourceVersionId) || ownIds.has(l.targetVersionId));
  const entries = buildLineage(datasetId, own, lineageLinks, versions);
  const options: VersionOption[] = versions.map((v) => ({ id: v.id, datasetId: v.datasetId, label: `${names.get(v.datasetId)}, version ${v.versionNo}` }));

  return (
    <div className="min-h-screen bg-paper">
      <main className="mx-auto max-w-5xl px-6 py-10">
        <StudyNav studyId={id} active="data" />
        <p className="mb-3 text-sm">
          <Link href={`/studies/${id}/data`} className="text-primary hover:underline">All datasets</Link> / <Link href={`/studies/${id}/data/${datasetId}`} className="text-primary hover:underline">{ds.name}</Link> / <span className="text-ink">Compare, validate and lineage</span>
        </p>
        <h1 className="text-xl font-semibold text-navy">{ds.name}: compare, validate and lineage</h1>
        <p className="mt-1 max-w-3xl text-sm text-navy/65">
          Compare two versions, check a version against the protocol variables linked to this dataset, and see where each version came from.
          Every figure is counted from the stored data.
        </p>
        <LineageView studyId={id} datasetId={datasetId} currentVersionId={(ds.current_version_id as string | null) ?? null} entries={entries}
          options={options} names={Object.fromEntries(names)} canWrite={a.canWrite} />
      </main>
    </div>
  );
}
