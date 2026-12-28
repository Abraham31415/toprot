import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { createClient } from "@/lib/supabase/server";
import { LibraryView, type LibraryDoc } from "@/components/library/library-view";
import { LibraryAccessForm } from "@/components/library/library-access-form";
import { OrcidWorks } from "@/components/library/orcid-works";
import { ReferenceFileImport } from "@/components/library/reference-file-import";
import { parseLimits } from "@/lib/pdf/limits";
import { embeddingsEnabled } from "@/lib/pdf/embed";
import Link from "next/link";
import { visibleFilings, type Filing } from "@/lib/pdf/filing";
import { Hint } from "@/components/ds/hint";

export const metadata = { title: "PDF library" };
// Text extraction runs on the server when a PDF is added; give large files time.
export const maxDuration = 60;

export default async function LibraryPage({ searchParams }: { searchParams?: Promise<Record<string, string | undefined>> }) {
  // ?file=<project id> starts uploads filed under that project, for links from a project (the protocol's Background, PR 11).
  const fileUnder = (await searchParams)?.file ?? "";
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  const supabase = await createClient();
  // The lookups below need only the profile, so they all start together; the shared PDFs and other projects' titles follow in one more round.
  const [{ docs: data, limits }, filedRaw, { data: ownStudies }, { data: notes }, { data: access }] = await Promise.all([
    ownDocuments(supabase, profile.id),
    // The projects each PDF is filed under (reorganisation plan, PR 8).
    visibleFilings(supabase),
    // The user's own projects, to file under and filter by.
    supabase.from("studies").select("id, title").eq("owner_id", profile.id).order("title").limit(500),
    // The user's saved AI answers and comparisons (newest first).
    supabase.from("pdf_ai_notes").select("id, kind, title, created_at").eq("owner_id", profile.id).order("created_at", { ascending: false }).limit(200),
    // The user's library link, for "Open via my library". Missing until the library-access migration has run.
    supabase.from("user_library_access").select("proxy_prefix").eq("user_id", profile.id).maybeSingle(),
  ]);
  const mine = new Set(data.map((d) => d.id));
  // Before the filing migration each PDF has its old single link.
  const filings: Filing[] = filedRaw ?? data.filter((d) => d.study_id).map((d) => ({ documentId: d.id, studyId: d.study_id as string, referenceId: d.reference_id, shared: d.shared_with_project === true }));
  // PDFs other people shared with the team of a project this user is on (row-level security returns only those).
  const sharedFilings = filings.filter((f) => f.shared && !mine.has(f.documentId));
  const sharedIds = [...new Set(sharedFilings.map((f) => f.documentId))].slice(0, 500);
  const ownTitles = new Map((ownStudies ?? []).map((s) => [s.id as string, s.title as string]));
  const otherStudies = [...new Set(filings.map((f) => f.studyId))].filter((sid) => !ownTitles.has(sid));
  const [{ data: sharedDocs }, { data: studyRows }] = await Promise.all([
    sharedIds.length
      ? supabase.from("pdf_documents").select("id, title, page_count").in("id", sharedIds).neq("owner_id", profile.id).order("created_at", { ascending: false })
      : Promise.resolve({ data: [] as { id: string; title: string; page_count: number | null }[] }),
    otherStudies.length ? supabase.from("studies").select("id, title").in("id", otherStudies) : Promise.resolve({ data: [] as { id: string; title: string }[] }),
  ]);
  const sharedStudyOf = new Map(sharedFilings.map((f) => [f.documentId, f.studyId]));
  const sharedRows = (sharedDocs ?? []).map((d) => ({ ...d, study_id: sharedStudyOf.get(d.id as string) ?? null }));
  const studyTitle = new Map([...ownTitles, ...(studyRows ?? []).map((s) => [s.id as string, s.title as string] as const)]);
  const byDoc = new Map<string, Filing[]>();
  for (const f of filings) if (mine.has(f.documentId)) byDoc.set(f.documentId, [...(byDoc.get(f.documentId) ?? []), f]);
  const docs: LibraryDoc[] = data.map((d) => ({
    ...d,
    projects: (byDoc.get(d.id) ?? []).map((f) => ({ id: f.studyId, title: studyTitle.get(f.studyId) ?? "A project", referenceId: f.referenceId, shared: f.shared })),
  }));
  return (
    <div className="min-h-screen bg-paper">
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <h1 className="text-xl font-semibold text-navy">PDF library</h1>
        <Hint className="mt-1" label="Who can see these"><p>Your PDFs are private unless you share one with the team of a project it is filed under.</p></Hint>
        <div className="mt-6">
          <LibraryView docs={docs} userId={profile.id} limits={limits} meaningSearch={embeddingsEnabled()} studies={(ownStudies ?? []) as { id: string; title: string }[]} initialFileUnder={fileUnder} />
        </div>
        <div className="mt-6">
          <ReferenceFileImport studies={(ownStudies ?? []) as { id: string; title: string }[]} />
        </div>
        <div className="mt-3">
          <OrcidWorks linkedOrcid={profile.orcid_id ?? null} studies={(ownStudies ?? []) as { id: string; title: string }[]} />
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

/** The plan's limits, then the user's own PDFs a page of rows at a time, up to the plan's maximum (so the list is never unbounded). */
async function ownDocuments(supabase: Awaited<ReturnType<typeof createClient>>, ownerId: string) {
  const { data: rawLimits } = await supabase.rpc("pdf_library_limits");
  const limits = parseLimits(rawLimits);
  const docs: LibraryDoc[] = [];
  const PAGE = 1000, cap = Math.min(Math.max(limits.maxDocuments, 100), 10_000);
  for (let from = 0; from < cap; from += PAGE) {
    const { data: rows } = await supabase
      .from("pdf_documents")
      .select("id, title, status, page_count, file_size, folder, tags, doi, study_id, reference_id, created_at, text_source, ocr_pending, shared_with_project")
      .eq("owner_id", ownerId)
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, Math.min(from + PAGE, cap) - 1);
    docs.push(...((rows ?? []) as LibraryDoc[]));
    if (!rows || rows.length < PAGE) break;
  }
  return { docs, limits };
}
