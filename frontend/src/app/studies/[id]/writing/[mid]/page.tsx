import { filingsForStudy } from "@/lib/pdf/filing";
import { redirect, notFound } from "next/navigation";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { createClient } from "@/lib/supabase/server";
import { ManuscriptEditor } from "@/components/writing/manuscript-editor";
import type { RefRow } from "@/lib/refs/convert";
import type { Doc } from "@/lib/writing/doc";
import type { TemplateId } from "@/lib/writing/templates";
import { isJournalId } from "@/lib/writing/journals";
import { CUSTOM_JOURNAL_ID, parseCustomJournal } from "@/lib/writing/custom-journal";
import { parseJournalReview } from "@/lib/writing/journal-review";
import { isUuid } from "@/lib/refs/validate";
import { roleOf } from "@/lib/collab/access";
import { can } from "@/lib/collab/roles";
import { allColumns, cleanCells, customColumns, type Cells } from "@/lib/evidence/model";
import type { RefPdf } from "@/components/writing/manuscript-editor";

export const metadata = { title: "Manuscript" };

export default async function ManuscriptPage({ params, searchParams }: { params: Promise<{ id: string; mid: string }>; searchParams: Promise<{ thread?: string }> }) {
  const { id: studyId, mid } = await params;
  const { thread } = await searchParams;
  if (!isUuid(studyId) || !isUuid(mid)) notFound();
  const supabase = await createClient();

  // Every lookup starts at once; only the highlights wait on the filed PDFs, so the editor costs about three round trips instead of eight.
  const [profile, { data: study }, { data: ms }, { data: refs }, { data: evidence }, pdfs, role, { data: tj }, { data: linked }, { data: cj }, { data: jr }, screened, { data: ownColumns }] = await Promise.all([
    getCurrentProfile(),
    supabase.from("studies").select("id, title, owner_id").eq("id", studyId).single(),
    supabase.from("manuscripts").select("id, study_id, title, template, style_id, revision, content").eq("id", mid).eq("study_id", studyId).single(),
    supabase.from("study_references").select("*").eq("study_id", studyId).order("display_order", { ascending: true }),
    // Reading notes from the evidence table, shown beside each reference while writing. Empty if the table is not set up yet.
    supabase.from("study_evidence").select("reference_id, cells").eq("study_id", studyId),
    linkedPdfs(supabase, studyId),
    roleOf(supabase, studyId),
    // Read on its own, so the editor still opens if the target_journal column has not been added to this database yet.
    supabase.from("manuscripts").select("target_journal").eq("id", mid).maybeSingle(),
    supabase.rpc("study_linked_references", { p_study: studyId }),
    // Also on its own, for the same reason: a database without the custom_journal column still opens the editor.
    supabase.from("manuscripts").select("custom_journal").eq("id", mid).maybeSingle(),
    supabase.from("manuscripts").select("journal_fit_review").eq("id", mid).maybeSingle(),
    // A project that has screened records is a review: Writing then offers its report tables and figures.
    supabase.from("reference_screening").select("reference_id").eq("study_id", studyId).limit(1),
    supabase.from("study_evidence_columns").select("key, label, help").eq("study_id", studyId).order("created_at", { ascending: true }),
  ]);
  const customJournal = parseCustomJournal(cj?.custom_journal);
  if (!profile) redirect("/login");
  const notes: Record<string, Cells> = Object.fromEntries((evidence ?? []).map((e) => [e.reference_id as string, cleanCells(e.cells)]));
  if (!study || !ms) notFound();
  const targetJournal = isJournalId(tj?.target_journal) || (tj?.target_journal === CUSTOM_JOURNAL_ID && customJournal) ? (tj!.target_journal as string) : null;
  const references = [...(refs ?? []), ...((linked as unknown[] | null) ?? []).map((r) => ({ ...(r as object), id: (r as { link_id: string }).link_id }))] as (RefRow & { id: string })[];

  return (
    <div className="min-h-screen bg-paper">
      <ManuscriptEditor
        manuscript={{ id: ms.id, studyId, studyTitle: study.title, title: ms.title, template: ms.template as TemplateId, styleId: ms.style_id, targetJournal, customJournal, journalReview: parseJournalReview(jr?.journal_fit_review), revision: ms.revision, content: ms.content as Doc }}
        references={references}
        notes={notes} noteColumns={allColumns(customColumns(ownColumns))}
        pdfs={pdfs}
        readOnly={!can(role, "write")}
        canComment={can(role, "comment")}
        initialThread={thread && isUuid(thread) ? thread : null}
        userId={profile.id}
        myName={profile.full_name || "Someone"}
        myOrcid={profile.orcid_id ?? null}
        review={!!screened.data?.length}
      />
    </div>
  );
}

/** PDFs filed under this project against one of its references, with their highlights: the user's own, and ones their owners shared with the project team. */
async function linkedPdfs(supabase: Awaited<ReturnType<typeof createClient>>, studyId: string): Promise<Record<string, RefPdf[]>> {
  const pdfs: Record<string, RefPdf[]> = {};
  const filed = await filingsForStudy(supabase, studyId, { withReference: true });
  const refOf = new Map(filed.map((f) => [f.documentId, f.referenceId as string]));
  if (!refOf.size) return pdfs;
  const ids = [...refOf.keys()];
  // The titles and the highlights both need only the document ids, so they load together.
  const [{ data: docs }, { data: hl }] = await Promise.all([
    supabase.from("pdf_documents").select("id, title").in("id", ids),
    supabase.from("pdf_annotations").select("document_id, page, quote, note").in("document_id", ids).not("quote", "is", null).order("page").order("created_at").limit(2000),
  ]);
  for (const d of docs ?? []) {
    const highlights = (hl ?? []).filter((h) => h.document_id === d.id).map((h) => ({ page: h.page as number, quote: h.quote as string, note: (h.note as string | null) ?? null }));
    (pdfs[refOf.get(d.id as string) as string] ??= []).push({ id: d.id as string, title: d.title as string, highlights });
  }
  return pdfs;
}
