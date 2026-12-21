import { redirect, notFound } from "next/navigation";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/refs/validate";
import { Reader, type ReaderDoc, type Annotation, type SharedView, type StudyOption } from "@/components/library/reader";
import { samePaperAs } from "@/lib/pdf/duplicates";
import { filingsForDocuments } from "@/lib/pdf/filing";
import type { FilingReference, ReaderFiling } from "@/components/library/pdf-projects";

export const metadata = { title: "PDF reader" };

export default async function ReaderPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ page?: string }> }) {
  const { id } = await params;
  const { page } = await searchParams;
  if (!isUuid(id)) notFound();
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  const supabase = await createClient();
  const { data: doc } = await supabase.from("pdf_documents").select("id, title, status, page_count, file_size, folder, tags, notes, doi, study_id, reference_id, original_filename, metadata, created_at, text_source, ocr_pending, shared_with_project, owner_id").eq("id", id).maybeSingle();
  if (!doc) notFound();
  // The projects it is filed under. Row-level security shows the owner every filing, and anyone else only those shared with a project
  // they are on.
  const filings = (await filingsForDocuments(supabase, [id])).get(id) ?? [];
  const filedIds = filings.map((f) => f.studyId);
  const { data: filedStudies } = filedIds.length ? await supabase.from("studies").select("id, title").in("id", filedIds) : { data: [] };
  const titleOf = new Map((filedStudies ?? []).map((s) => [s.id as string, s.title as string]));
  // Someone on the project team opening a PDF its owner shared: read only, and quoting into the evidence table only with write access.
  let shared: SharedView | null = null;
  if (doc.owner_id !== profile.id) {
    const first = filings.find((f) => f.shared);
    if (!first) notFound();
    const { data: canWrite } = await supabase.rpc("can_write_study", { p_study: first.studyId });
    shared = { projectTitle: titleOf.get(first.studyId) ?? "this project", canWrite: canWrite === true };
  }
  const [{ data: annotations }, { data: studies }, { data: refs }, { data: library }] = await Promise.all([
    supabase.from("pdf_annotations").select("id, page, quote, note, color, created_at").eq("document_id", id).order("page").order("created_at"),
    supabase.from("studies").select("id, title").eq("owner_id", profile.id).order("title"),
    supabase.from("study_references").select("id, study_id, title, year").in("study_id", filedIds.length ? filedIds : ["00000000-0000-0000-0000-000000000000"]).order("title").limit(5000),
    supabase.from("pdf_documents").select("id, title, doi").eq("owner_id", profile.id),
  ]);
  const readerFilings: ReaderFiling[] = filings.map((f) => ({ studyId: f.studyId, title: titleOf.get(f.studyId) ?? "A project", referenceId: f.referenceId, shared: f.shared }));
  const samePaper = shared ? [] : samePaperAs({ id: doc.id, title: doc.title, doi: doc.doi }, (library ?? []) as { id: string; title: string; doi: string | null }[]).slice(0, 3);
  const start = Math.min(Math.max(parseInt(page ?? "1", 10) || 1, 1), Math.max(doc.page_count ?? 1, 1));
  return (
    <div className="min-h-screen bg-paper">
      <Reader doc={doc as ReaderDoc} annotations={(annotations ?? []) as Annotation[]} studies={(studies ?? []) as StudyOption[]} references={(refs ?? []) as FilingReference[]} filings={readerFilings} initialPage={start} samePaper={samePaper} shared={shared} />
    </div>
  );
}
