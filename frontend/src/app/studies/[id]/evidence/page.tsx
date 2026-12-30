import { redirect, notFound } from "next/navigation";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { createClient } from "@/lib/supabase/server";
import { StudyNav } from "@/components/study-nav";
import { roleOf } from "@/lib/collab/access";
import { can } from "@/lib/collab/roles";
import { cleanCells, customColumns, evidenceRefFor, MAX_ROWS, type EvidenceRowData } from "@/lib/evidence/model";
import { readSuggestions } from "@/lib/evidence/fill";
import { filingsForStudy } from "@/lib/pdf/filing";
import type { RefRow } from "@/lib/refs/convert";
import { EvidenceTable } from "./evidence-table";

export const metadata = { title: "Evidence table" };

/** Every suggestion of the project. The database returns at most 1000 rows at a time. */
async function allSuggestions(db: Awaited<ReturnType<typeof createClient>>, studyId: string) {
  const out: unknown[] = [];
  for (let from = 0; from < 10_000; from += 1000) {
    const { data } = await db.from("study_evidence_suggestions").select("row_id, column_key, state, source, value, quote, page").eq("study_id", studyId)
      .order("row_id").order("column_key").range(from, from + 999);
    out.push(...(data ?? []));
    if ((data ?? []).length < 1000) break;
  }
  return out;
}

export default async function EvidencePage({ params }: { params: Promise<{ id: string }> }) {
  const { id: studyId } = await params;
  const supabase = await createClient();
  // The profile and the project row do not depend on each other, so they load together.
  const [profile, { data: study }] = await Promise.all([getCurrentProfile(), supabase.from("studies").select("id, title").eq("id", studyId).single()]);
  if (!profile) redirect("/login");
  if (!study) notFound();

  const [{ data: refs }, { data: rows, error: rowsError }, role, { data: columnRows, error: columnError }, suggestionRows, { data: allowed }, { data: withAbstract }, filings] = await Promise.all([
    supabase.from("study_references").select("id, doi, pmid, authors, author_details, title, journal, year, volume, issue, pages, url, work_type").eq("study_id", studyId).order("display_order").limit(1000),
    supabase.from("study_evidence").select("id, reference_id, display_order, cells, updated_at").eq("study_id", studyId).order("display_order").limit(MAX_ROWS),
    roleOf(supabase, studyId),
    supabase.from("study_evidence_columns").select("key, label, help").eq("study_id", studyId).order("created_at", { ascending: true }),
    allSuggestions(supabase, studyId),
    supabase.rpc("evidence_tools_allowed", { p_study: studyId }),
    supabase.from("study_references").select("id").eq("study_id", studyId).not("abstract", "is", null).neq("abstract", "").limit(2000),
    filingsForStudy(supabase, studyId, { withReference: true }),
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
          Your notes show beside the reference when you cite it in Writing.
        </p>
        {rowsError ? (
          <p role="alert" className="mt-6 rounded-md border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
            The evidence table is not available yet. The database update that adds it has not been applied.
          </p>
        ) : (
          <EvidenceTable studyId={study.id} studyTitle={study.title} references={references} initialRows={evidence} canWrite={can(role, "write")}
            initialColumns={customColumns(columnRows)} initialSuggestions={readSuggestions(suggestionRows)} access={columnError ? "not_ready" : allowed === true ? "yes" : "upgrade"}
            abstracts={(withAbstract ?? []).map((r) => r.id as string)} pdfs={filings.map((f) => f.referenceId).filter((x): x is string => !!x)} />
        )}
      </main>
    </div>
  );
}
