import { redirect, notFound } from "next/navigation";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { createClient } from "@/lib/supabase/server";
import { StudyNav } from "@/components/study-nav";
import { roleOf } from "@/lib/collab/access";
import { can } from "@/lib/collab/roles";
import { cleanCells, evidenceRefFor, MAX_ROWS, type EvidenceRowData } from "@/lib/evidence/model";
import type { RefRow } from "@/lib/refs/convert";
import { EvidenceTable } from "./evidence-table";

export const metadata = { title: "Evidence table" };

export default async function EvidencePage({ params }: { params: Promise<{ id: string }> }) {
  const { id: studyId } = await params;
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  const supabase = await createClient();
  const { data: study } = await supabase.from("studies").select("id, title").eq("id", studyId).single();
  if (!study) notFound();

  const [{ data: refs }, { data: rows, error: rowsError }, role] = await Promise.all([
    supabase.from("study_references").select("id, doi, pmid, authors, author_details, title, journal, year, volume, issue, pages, url, work_type").eq("study_id", studyId).order("display_order").limit(1000),
    supabase.from("study_evidence").select("id, reference_id, display_order, cells, updated_at").eq("study_id", studyId).order("display_order").limit(MAX_ROWS),
    roleOf(supabase, studyId),
  ]);
  const references = ((refs ?? []) as (RefRow & { id: string })[]).map(evidenceRefFor);
  const evidence: EvidenceRowData[] = (rows ?? []).map((r) => ({ id: r.id as string, referenceId: r.reference_id as string, order: r.display_order as number, cells: cleanCells(r.cells), updatedAt: r.updated_at as string }));

  return (
    <div className="min-h-screen bg-paper">
      <main className="mx-auto max-w-[1400px] px-6 py-10">
        <StudyNav studyId={study.id} active="evidence" />
        <h1 className="text-xl font-semibold text-navy">Evidence table</h1>
        <p className="mt-1 text-sm text-navy/65">{study.title}</p>
        <p className="mt-3 max-w-3xl text-sm text-navy/65">
          Your reading notes for each study, kept with the project. Read each paper and fill in the columns yourself: ToProt does not
          summarise findings. Your notes show beside the reference when you cite it in Writing.
        </p>
        {rowsError ? (
          <p role="alert" className="mt-6 rounded-md border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
            The evidence table is not available yet. The database update that adds it has not been applied.
          </p>
        ) : (
          <EvidenceTable studyId={study.id} studyTitle={study.title} references={references} initialRows={evidence} canWrite={can(role, "write")} />
        )}
      </main>
    </div>
  );
}
