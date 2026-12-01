import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { StudyNav } from "@/components/study-nav";
import { requireProject } from "@/lib/collab/access";
import { can } from "@/lib/collab/roles";
import type { MapDataset, MapVar } from "@/lib/datastudio/mapping";
import { MappingEditor } from "./mapping-editor";

export const metadata = { title: "Protocol to Data Studio mapping" };

export default async function MappingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const a = await requireProject(id, "read");
  if (!a.ok) { if (a.status === 401) redirect("/login"); notFound(); }
  const db = a.supabase;
  const [{ data: study }, { data: pv }, { data: dsets }, { data: maps }] = await Promise.all([
    db.from("studies").select("id, title").eq("id", id).single(),
    db.from("protocol_versions").select("id, version_number").eq("study_id", id).order("version_number", { ascending: false }).limit(1).maybeSingle(),
    db.from("ds_datasets").select("id, name, current_version_id").eq("study_id", id).is("deleted_at", null).order("name"),
    db.from("ds_variable_mappings").select("variable_slug, dataset_id, column_name").eq("study_id", id),
  ]);
  if (!study) notFound();
  const { data: vars } = pv ? await db.from("protocol_variables").select("variable_name, variable_slug, variable_type, role").eq("protocol_version_id", pv.id).order("display_order") : { data: [] };
  const ids = (dsets ?? []).map((d) => d.current_version_id).filter((x): x is string => typeof x === "string");
  const { data: versions } = ids.length ? await db.from("ds_versions").select("id, variables").in("id", ids) : { data: [] };
  const vmap = new Map((versions ?? []).map((v) => [v.id as string, (Array.isArray(v.variables) ? v.variables : []) as { name: string; type: string }[]]));
  const datasets: MapDataset[] = (dsets ?? []).filter((d) => vmap.has(d.current_version_id as string)).map((d) => ({ id: d.id as string, name: d.name as string, columns: vmap.get(d.current_version_id as string)!.map((c) => ({ name: c.name, type: c.type })) }));
  const protocolVars: MapVar[] = (vars ?? []).map((v) => ({ slug: v.variable_slug as string, name: v.variable_name as string, type: v.variable_type as string, role: v.role as string }));

  return (
    <div className="min-h-screen bg-paper">
      <main className="mx-auto max-w-5xl px-6 py-10">
        <StudyNav studyId={id} active="data" />
        <p className="mb-3 text-sm"><Link href={`/studies/${id}/data`} className="text-primary hover:underline">Data Studio</Link> / <span className="text-ink">Protocol mapping</span></p>
        <h1 className="text-xl font-semibold text-navy">Protocol to Data Studio mapping</h1>
        <p className="mt-1 text-sm text-navy/65">{study.title}{pv ? `, protocol version ${pv.version_number}` : ""}</p>
        <p className="mt-3 max-w-3xl text-sm text-navy/65">
          Link each protocol variable to the dataset column that holds it. Suggestions match names only and are not saved until you confirm
          them. The consistency report and dataset validation use these links.
        </p>
        {!protocolVars.length ? <p className="mt-6 text-sm text-navy/65">The protocol has no variables yet.</p>
          : !datasets.length ? <p className="mt-6 text-sm text-navy/65">Import a dataset first.</p>
          : <MappingEditor studyId={id} vars={protocolVars} datasets={datasets} saved={(maps ?? []).map((m) => ({ slug: m.variable_slug as string, datasetId: m.dataset_id as string, column: m.column_name as string }))} canWrite={can(a.role, "write")} />}
      </main>
    </div>
  );
}
