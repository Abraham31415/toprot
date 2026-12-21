import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { StudyNav } from "@/components/study-nav";
import { Hint } from "@/components/ds";
import { roleOf } from "@/lib/collab/access";
import { can } from "@/lib/collab/roles";
import { DocumentsPanel, type ProjectDoc } from "./documents-panel";

export const metadata: Metadata = { title: "Project documents", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function DocumentsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: studyId } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=/studies/${studyId}/documents`);
  const { data: study } = await supabase.from("studies").select("id, title").eq("id", studyId).single();
  if (!study) notFound();
  const role = await roleOf(supabase, studyId);
  if (!role) notFound();
  // Before the database update is pasted the table is missing; the page then shows an empty list and a note.
  const { data, error } = await supabase.from("project_documents").select("id, name, mime, size_bytes, source, uploaded_by, created_at").eq("study_id", studyId).order("created_at", { ascending: false }).limit(500);
  const docs = (data ?? []) as ProjectDoc[];
  const ids = [...new Set(docs.map((d) => d.uploaded_by).filter((x): x is string => !!x))];
  const { data: people } = ids.length ? await supabase.from("profiles").select("id, full_name").in("id", ids) : { data: [] };
  const names = Object.fromEntries(((people ?? []) as { id: string; full_name: string | null }[]).map((p) => [p.id, p.full_name ?? "Someone"]));
  return (
    <div className="min-h-screen bg-paper">
      <div className="mx-auto max-w-4xl px-4 pb-16 pt-10 sm:px-6">
        <StudyNav studyId={study.id} active="documents" />
        <h1 className="mb-1 text-xl font-semibold text-navy">Documents</h1>
        <p className="mb-4 text-sm text-navy/70">Files that belong to this project, such as approval letters, consent forms and data collection tools.</p>
        {error && <p className="mb-4 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm">Project documents need a database update that is not in place yet.</p>}
        <DocumentsPanel studyId={studyId} userId={user.id} canUpload={can(role, "write")} isOwner={role === "owner"} docs={docs} names={names} />
        <Hint className="mt-4">
          <p>Documents are private to the people on this project. PDF, Word, Excel, PowerPoint, CSV, text, RTF, PNG and JPEG, up to 25 MB each. They count towards the same storage as Data Studio.</p>
          <p>To bring files from Google Drive or OneDrive, connect them on your <Link href="/account" className="underline">Account page</Link>. Reference files go in through References, PDFs to read through the Library, and data sets through Data Studio, which each have the same buttons.</p>
        </Hint>
      </div>
    </div>
  );
}
