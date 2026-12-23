import { filingsForStudy } from "@/lib/pdf/filing";
import { redirect, notFound } from "next/navigation";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { createClient } from "@/lib/supabase/server";
import { ManuscriptEditor } from "@/components/writing/manuscript-editor";
import type { RefRow } from "@/lib/refs/convert";
import type { Doc } from "@/lib/writing/doc";
import type { TemplateId } from "@/lib/writing/templates";
import { isJournalId } from "@/lib/writing/journals";
import { isUuid } from "@/lib/refs/validate";
import { roleOf } from "@/lib/collab/access";
import { can } from "@/lib/collab/roles";
import { cleanCells, type Cells } from "@/lib/evidence/model";
import type { RefPdf } from "@/components/writing/manuscript-editor";

export const metadata = { title: "Manuscript" };

export default async function ManuscriptPage({ params, searchParams }: { params: Promise<{ id: string; mid: string }>; searchParams: Promise<{ thread?: string }> }) {
  const { id: studyId, mid } = await params;
  const { thread } = await searchParams;
  if (!isUuid(studyId) || !isUuid(mid)) notFound();
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  const supabase = await createClient();

  const [{ data: study }, { data: ms }, { data: refs }, { data: evidence }] = await Promise.all([
    supabase.from("studies").select("id, title, owner_id").eq("id", studyId).single(),
    supabase.from("manuscripts").select("id, study_id, title, template, style_id, revision, content").eq("id", mid).eq("study_id", studyId).single(),
    supabase.from("study_references").select("*").eq("study_id", studyId).order("display_order", { ascending: true }),
    // Reading notes from the evidence table, shown beside each reference while writing. Empty if the table is not set up yet.
    supabase.from("study_evidence").select("reference_id, cells").eq("study_id", studyId),
  ]);
  const notes: Record<string, Cells> = Object.fromEntries((evidence ?? []).map((e) => [e.reference_id as string, cleanCells(e.cells)]));
  if (!study || !ms) notFound();
  // PDFs linked to this study's references, with their highlights: the user's own, and ones their owners shared with the project team.
  const pdfs: Record<string, RefPdf[]> = {};
  // Filed under this project against one of its references (lib/pdf/filing.ts).
  const filed = await filingsForStudy(supabase, studyId, { withReference: true });
  const refOf = new Map(filed.map((f) => [f.documentId, f.referenceId as string]));
  const { data: filedDocs } = refOf.size ? await supabase.from("pdf_documents").select("id, title").in("id", [...refOf.keys()]) : { data: [] };
  const linkedPdfs = (filedDocs ?? []).map((d) => ({ ...d, reference_id: refOf.get(d.id as string) ?? null }));
  if (linkedPdfs.length) {
    const { data: hl } = await supabase.from("pdf_annotations").select("document_id, page, quote, note").in("document_id", linkedPdfs.map((d) => d.id as string)).not("quote", "is", null).order("page").order("created_at").limit(2000);
    for (const d of linkedPdfs) {
      const highlights = (hl ?? []).filter((h) => h.document_id === d.id).map((h) => ({ page: h.page as number, quote: h.quote as string, note: (h.note as string | null) ?? null }));
      (pdfs[d.reference_id as string] ??= []).push({ id: d.id as string, title: d.title as string, highlights });
    }
  }
  const role = await roleOf(supabase, study.id);
  // Read on its own, so the editor still opens if the target_journal column has not been added to this database yet.
  const { data: tj } = await supabase.from("manuscripts").select("target_journal").eq("id", mid).maybeSingle();
  const targetJournal = isJournalId(tj?.target_journal) ? (tj!.target_journal as string) : null;

  return (
    <div className="min-h-screen bg-paper">
      <ManuscriptEditor
        manuscript={{ id: ms.id, studyId, studyTitle: study.title, title: ms.title, template: ms.template as TemplateId, styleId: ms.style_id, targetJournal, revision: ms.revision, content: ms.content as Doc }}
        references={[...(refs ?? []), ...(((await supabase.rpc("study_linked_references", { p_study: studyId })).data as unknown[] | null) ?? []).map((r) => ({ ...(r as object), id: (r as { link_id: string }).link_id }))] as (RefRow & { id: string })[]}
        notes={notes}
        pdfs={pdfs}
        readOnly={!can(role, "write")}
        canComment={can(role, "comment")}
        initialThread={thread && isUuid(thread) ? thread : null}
        userId={profile.id}
        myName={profile.full_name || "Someone"}
        myOrcid={profile.orcid_id ?? null}
      />
    </div>
  );
}
