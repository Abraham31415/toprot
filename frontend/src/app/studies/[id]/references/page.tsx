import { redirect, notFound } from "next/navigation";
import { filingsForStudy } from "@/lib/pdf/filing";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { createClient } from "@/lib/supabase/server";
import { StudyNav } from "@/components/study-nav";
import { ReferenceManager, type StudyRefRow } from "./reference-manager";
import { zoteroStatus } from "./zotero-actions";
import { LinkedReferences, type LinkedRef } from "./linked-references";
import { roleOf } from "@/lib/collab/access";
import { can } from "@/lib/collab/roles";
import { pdfsForReferences } from "@/lib/refs/pdf-in-library";

// "Save PDF to library" downloads a free copy and extracts its text on the server; give it the PDF library's time.
export const maxDuration = 60;

/** Most references loaded into the manager at once. */
const REFERENCE_PAGE_LIMIT = 1000;

export default async function ReferencesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: studyId } = await params;
  const supabase = await createClient();
  // The profile and the project row do not depend on each other, so they load together.
  const [profile, { data: study }] = await Promise.all([getCurrentProfile(), supabase.from("studies").select("id, title, owner_id").eq("id", studyId).single()]);
  if (!profile) redirect("/login");

  if (!study) notFound();

  // The manager searches, groups and de-duplicates in the browser, so it needs the list loaded. Bound the load so one very large
  // study cannot make the page slow or heavy; a notice below says when the list is cut off.
  const [{ data: references, count: totalReferences }, { data: collections }] = await Promise.all([
    supabase.from("study_references").select("*", { count: "exact" }).eq("study_id", studyId).order("display_order", { ascending: true }).range(0, REFERENCE_PAGE_LIMIT - 1),
    supabase.from("reference_collections").select("id, name").eq("study_id", studyId).order("name", { ascending: true }),
  ]);

  const isOwner = can(await roleOf(supabase, study.id), "write"); // may edit: owner or editor
  const { data: linked } = await supabase.rpc("study_linked_references", { p_study: study.id });
  // The user's own library link, for "Open via my library". Missing until the library-access migration has run.
  const { data: access } = await supabase.from("user_library_access").select("proxy_prefix").eq("user_id", profile.id).maybeSingle();
  // PDFs already in the user's own library for these references (linked to one, or with the same DOI), so the list shows
  // "PDF in your library" instead of offering to save it again.
  // Filed against this project's references (lib/pdf/filing.ts), or with the same DOI.
  const filedHere = await filingsForStudy(supabase, study.id, { withReference: true, limit: 5000 });
  const refOf = new Map(filedHere.map((f) => [f.documentId, f.referenceId]));
  const { data: withDoi } = await supabase.from("pdf_documents").select("id, doi")
    .eq("owner_id", profile.id).not("doi", "is", null).order("created_at", { ascending: false }).limit(5000);
  const myPdfs = [
    ...[...refOf].map(([id, reference_id]) => ({ id, reference_id, doi: null })),
    ...((withDoi ?? []) as { id: string; doi: string | null }[]).map((d) => ({ id: d.id, reference_id: refOf.get(d.id) ?? null, doi: d.doi })),
  ];
  const pdfIds = pdfsForReferences((references ?? []) as { id: string; doi: string | null }[], myPdfs);

  return (
    <div className="min-h-screen bg-paper">
      <main className="mx-auto max-w-4xl px-6 py-10">
        <StudyNav studyId={study.id} active="references" />
        <h1 className="text-xl font-semibold text-navy">References</h1>
        <p className="mt-1 text-sm text-navy/65">{study.title}</p>
        <p className="mt-3 text-sm text-navy/65">ToProt never generates or guesses a citation.</p>

        {(totalReferences ?? 0) > REFERENCE_PAGE_LIMIT && (
          <p role="status" className="mt-4 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
            This study has {totalReferences} references. The first {REFERENCE_PAGE_LIMIT} are shown here. Move some into another study or export the library to work with all of them.
          </p>
        )}

        <div className="mt-6">
          <ReferenceManager studyId={study.id} references={(references ?? []) as StudyRefRow[]} collections={(collections ?? []) as { id: string; name: string }[]} readOnly={!isOwner} proxyPrefix={(access?.proxy_prefix as string | undefined) ?? null} pdfIds={pdfIds} zotero={await zoteroStatus(study.id)} />
        </div>
        <LinkedReferences studyId={study.id} refs={(linked ?? []) as LinkedRef[]} canEdit={isOwner} />
      </main>
    </div>
  );
}
