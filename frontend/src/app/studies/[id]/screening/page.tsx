import { redirect, notFound } from "next/navigation";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { createClient } from "@/lib/supabase/server";
import { StudyNav } from "@/components/study-nav";
import { roleOf } from "@/lib/collab/access";
import { can } from "@/lib/collab/roles";
import { rowToRef, type RefRow } from "@/lib/refs/convert";
import { shortCitation } from "@/lib/literature/convert";
import type { FullText, TitleAbstract } from "@/lib/review/prisma";
import { criteriaKey, reviewCriteria, type Suggestion } from "@/lib/review/suggest";
import { ScreeningWorkspace, type LoggedSearch, type ScreenRef } from "./workspace";

export const metadata = { title: "Search and screening" };

export default async function ScreeningPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: studyId } = await params;
  const supabase = await createClient();
  // The profile and the project row do not depend on each other, so they load together.
  const [profile, { data: study }] = await Promise.all([getCurrentProfile(), supabase.from("studies").select("id, title").eq("id", studyId).single()]);
  if (!profile) redirect("/login");
  if (!study) notFound();

  const [refs, collections, searches, screening, settings, role, criteria, suggested] = await Promise.all([
    supabase.from("study_references").select("id, doi, pmid, authors, author_details, title, journal, year, volume, issue, pages, abstract, collection_id").eq("study_id", studyId).order("display_order").limit(2000),
    supabase.from("reference_collections").select("id, name, in_review").eq("study_id", studyId).order("name"),
    supabase.from("study_searches").select("id, source, kind, query, filters, searched_on, results_count, records_identified, note").eq("study_id", studyId).order("searched_on").order("created_at"),
    supabase.from("reference_screening").select("reference_id, title_abstract, full_text, exclusion_reason").eq("study_id", studyId),
    supabase.from("study_review_settings").select("duplicates_removed, automation_removed, other_removed").eq("study_id", studyId).maybeSingle(),
    roleOf(supabase, studyId),
    reviewCriteria(supabase, studyId),
    supabase.from("reference_screening_suggestions").select("reference_id, suggestion, reason, criteria, quote, downgraded_from, criteria_key").eq("study_id", studyId),
  ]);
  const unavailable = !!(collections.error || searches.error || screening.error || settings.error);
  const cols = (collections.data ?? []) as { id: string; name: string; in_review: boolean }[];

  const references: ScreenRef[] = ((refs.data ?? []) as (RefRow & { id: string; collection_id: string | null })[]).map((row) => {
    const r = rowToRef(row);
    const names = r.authors.map((a) => a.literal ?? [a.family, a.given?.replace(/[^A-Z]/g, "")].filter(Boolean).join(" ")).filter(Boolean);
    return {
      id: row.id, label: shortCitation(r.authors, r.year), title: r.title,
      authors: names.length > 6 ? `${names.slice(0, 6).join(", ")}, et al.` : names.join(", "),
      journal: [r.journal, r.year].filter(Boolean).join(" "), abstract: r.abstract ?? "", collectionId: row.collection_id ?? null,
      link: r.doi ? `https://doi.org/${r.doi}` : r.pmid ? `https://pubmed.ncbi.nlm.nih.gov/${r.pmid}/` : "",
    };
  });
  const logged: LoggedSearch[] = (searches.data ?? []).map((s) => ({
    id: s.id as string, source: s.source as string, kind: s.kind as LoggedSearch["kind"], query: s.query as string, filters: (s.filters as string) ?? "",
    searchedOn: s.searched_on as string, resultsCount: s.results_count as number | null, recordsIdentified: s.records_identified as number | null, note: (s.note as string) ?? "",
  }));
  // Only suggestions made against the protocol's current criteria are shown. If the table is missing (migration not applied), none are.
  const key = criteriaKey(criteria);
  const suggestions: Record<string, Suggestion> = Object.fromEntries((suggested.data ?? []).filter((x) => x.criteria_key === key).map((x) => [x.reference_id as string, {
    referenceId: x.reference_id as string, suggestion: x.suggestion as Suggestion["suggestion"], reason: x.reason as string, criteria: (x.criteria as string[]) ?? [],
    quote: (x.quote as string | null) ?? null, ...(x.downgraded_from ? { downgradedFrom: x.downgraded_from as "include" | "exclude" } : {}),
  }]));
  const decisions = Object.fromEntries((screening.data ?? []).map((d) => [d.reference_id as string, {
    titleAbstract: d.title_abstract as TitleAbstract | null, fullText: d.full_text as FullText | null, reason: (d.exclusion_reason as string) ?? "",
  }]));

  return (
    <div className="min-h-screen bg-paper">
      <main className="mx-auto max-w-6xl px-6 py-10">
        <StudyNav studyId={study.id} active="screening" />
        <h1 className="text-xl font-semibold text-navy">Search and screening</h1>
        <p className="mt-1 text-sm text-navy/65">{study.title}</p>
        <p className="mt-3 max-w-3xl text-sm text-navy/65">
          Nothing is screened automatically.
        </p>
        {unavailable ? (
          <p role="alert" className="mt-6 rounded-md border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
            Search and screening is not available yet. The database update that adds it has not been applied.
          </p>
        ) : (
          <ScreeningWorkspace
            studyId={study.id} studyTitle={study.title} canWrite={can(role, "write")} references={references}
            collections={cols.map((c) => ({ id: c.id, name: c.name }))} reviewCollections={cols.filter((c) => c.in_review).map((c) => c.id)} searches={logged} decisions={decisions}
            criteria={criteria} suggestions={suggestions}
            settings={{
              duplicates: (settings.data?.duplicates_removed as number) ?? 0, automation: (settings.data?.automation_removed as number) ?? 0, other: (settings.data?.other_removed as number) ?? 0,
            }}
          />
        )}
      </main>
    </div>
  );
}
