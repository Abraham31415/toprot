import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { createClient } from "@/lib/supabase/server";
import { LibraryView, type LibraryDoc } from "@/components/library/library-view";
import { LibraryAccessForm } from "@/components/library/library-access-form";
import { parseLimits } from "@/lib/pdf/limits";
import { embeddingsEnabled } from "@/lib/pdf/embed";
import Link from "next/link";

export const metadata = { title: "PDF library" };
// Text extraction runs on the server when a PDF is added; give large files time.
export const maxDuration = 60;

export default async function LibraryPage() {
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  const supabase = await createClient();
  const { data: rawLimits } = await supabase.rpc("pdf_library_limits");
  const limits = parseLimits(rawLimits);
  // The user's own PDFs, a page of rows at a time, up to their plan's maximum (a second line of defence so the list is never unbounded).
  const data: LibraryDoc[] = [];
  const PAGE = 1000, cap = Math.min(Math.max(limits.maxDocuments, 100), 10_000);
  for (let from = 0; from < cap; from += PAGE) {
    const { data: rows } = await supabase
      .from("pdf_documents")
      .select("id, title, status, page_count, file_size, folder, tags, doi, study_id, reference_id, created_at, text_source, ocr_pending, shared_with_project")
      .eq("owner_id", profile.id)
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, Math.min(from + PAGE, cap) - 1);
    data.push(...((rows ?? []) as LibraryDoc[]));
    if (!rows || rows.length < PAGE) break;
  }
  // PDFs other people shared with the team of a project this user is on (row-level security returns only those).
  const { data: sharedRows } = await supabase
    .from("pdf_documents")
    .select("id, title, page_count, study_id")
    .neq("owner_id", profile.id)
    .eq("shared_with_project", true)
    .order("created_at", { ascending: false })
    .limit(500);
  // The user's saved AI answers and comparisons (newest first).
  const { data: notes } = await supabase.from("pdf_ai_notes").select("id, kind, title, created_at").eq("owner_id", profile.id).order("created_at", { ascending: false }).limit(200);
  // The user's library link, for "Open via my library". Missing until the library-access migration has run.
  const { data: access } = await supabase.from("user_library_access").select("proxy_prefix").eq("user_id", profile.id).maybeSingle();
  const sharedStudies = [...new Set((sharedRows ?? []).map((r) => r.study_id as string))];
  const { data: studyRows } = sharedStudies.length ? await supabase.from("studies").select("id, title").in("id", sharedStudies) : { data: [] };
  const studyTitle = new Map((studyRows ?? []).map((s) => [s.id as string, s.title as string]));
  return (
    <div className="min-h-screen bg-paper">
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <h1 className="text-xl font-semibold text-navy">PDF library</h1>
        <p className="mt-1 text-sm text-navy/65">Private unless you share a PDF with the team of the study it is linked to.</p>
        <div className="mt-6">
          <LibraryView docs={data} userId={profile.id} limits={limits} meaningSearch={embeddingsEnabled()} />
        </div>
        {(notes ?? []).length > 0 && (
          <section aria-labelledby="notes-h" className="mt-8">
            <h2 id="notes-h" className="text-base font-semibold text-navy">Saved AI notes</h2>
            <p className="mt-1 text-xs text-navy/60">Answers and comparisons you saved. Private to you.</p>
            <ul className="mt-2 divide-y divide-line rounded-md border border-line bg-white">
              {(notes ?? []).map((n) => (
                <li key={n.id as string} className="px-3 py-2 text-sm">
                  <Link href={`/library/notes/${n.id}`} className="font-medium text-cobalt hover:underline">{n.title as string}</Link>
                  <span className="block text-xs text-navy/60">{n.kind === "comparison" ? "Comparison" : "Answer"} · saved {new Date(n.created_at as string).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {(sharedRows ?? []).length > 0 && (
          <section aria-labelledby="shared-h" className="mt-8">
            <h2 id="shared-h" className="text-base font-semibold text-navy">Shared with your project teams</h2>
            <p className="mt-1 text-xs text-navy/60">Read only. They don&apos;t count toward your library&apos;s limits.</p>
            <ul className="mt-2 divide-y divide-line rounded-md border border-line bg-white">
              {(sharedRows ?? []).map((r) => (
                <li key={r.id as string} className="px-3 py-2 text-sm">
                  <Link href={`/library/${r.id}`} className="font-medium text-cobalt hover:underline">{r.title as string}</Link>
                  <span className="block text-xs text-navy/60">{r.page_count ?? "?"} pages · {studyTitle.get(r.study_id as string) ?? "A project"}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        <LibraryAccessForm initial={(access?.proxy_prefix as string | undefined) ?? null} />
      </main>
    </div>
  );
}
