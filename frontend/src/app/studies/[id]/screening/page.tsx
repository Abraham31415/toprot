import { redirect, notFound } from "next/navigation";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { createClient } from "@/lib/supabase/server";
import { StudyNav } from "@/components/study-nav";
import { roleOf } from "@/lib/collab/access";
import { can } from "@/lib/collab/roles";
import { allRows } from "@/lib/supabase/all-rows";
import { SCREEN_DETAIL_COLUMNS, screenDetail, type ScreenRef } from "@/lib/review/screen-ref";
import { reportLinks } from "@/lib/review/included";
import type { RefRow } from "@/lib/refs/convert";
import { decodeCodes } from "@/lib/refs/model";
import type { FullText, TitleAbstract } from "@/lib/review/prisma";
import { criteriaKey, reviewCriteria, type Suggestion } from "@/lib/review/suggest";
import type { FullTextSuggestion } from "@/lib/review/fulltext-suggest";
import { linkedPdfs } from "@/lib/review/pdf-passages";
import { consensus, pairAgreements, type Stage, type Vote } from "@/lib/review/dual";
import { ScreeningWorkspace, type DualData, type LoggedSearch } from "./workspace";

export const metadata = { title: "Search and screening" };

export default async function ScreeningPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: studyId } = await params;
  const supabase = await createClient();
  // The profile and the project row do not depend on each other, so they load together.
  const [profile, { data: study }] = await Promise.all([getCurrentProfile(), supabase.from("studies").select("id, title").eq("id", studyId).single()]);
  if (!profile) redirect("/login");
  if (!study) notFound();

  const [refs, collections0, searches, screening, settings, role, criteria, suggested, links, pdfs, ftSaved] = await Promise.all([
    // Every record's id and collection only: a review can hold tens of thousands, and the browser asks for the details of those on screen.
    allRows<{ id: string; collection_id: string | null }>((from, to) => supabase.from("study_references").select("id, collection_id").eq("study_id", studyId).order("display_order").order("id").range(from, to)),
    supabase.from("reference_collections").select("id, name, in_review, other_methods").eq("study_id", studyId).order("name"),
    supabase.from("study_searches").select("id, source, kind, query, filters, searched_on, results_count, records_identified, note").eq("study_id", studyId).order("searched_on").order("created_at"),
    allRows<{ reference_id: string; title_abstract: string | null; full_text: string | null; exclusion_reason: string | null }>((from, to) => supabase.from("reference_screening").select("reference_id, title_abstract, full_text, exclusion_reason").eq("study_id", studyId).order("reference_id").range(from, to)),
    supabase.from("study_review_settings").select("duplicates_removed, automation_removed, other_removed").eq("study_id", studyId).maybeSingle(),
    roleOf(supabase, studyId),
    reviewCriteria(supabase, studyId),
    allRows<{ reference_id: string; suggestion: string; reason: string; criteria: string[] | null; quote: string | null; downgraded_from: string | null; criteria_key: string }>((from, to) =>
      supabase.from("reference_screening_suggestions").select("reference_id, suggestion, reason, criteria, quote, downgraded_from, criteria_key").eq("study_id", studyId).order("reference_id").range(from, to)),
    reportLinks(supabase, studyId),
    linkedPdfs(supabase, studyId),
    // The signed-in person's own full-text suggestions. Missing before 20270323090000_review_ai_fulltext_rob.sql: then there are none.
    supabase.from("review_ai_suggestions").select("reference_id, payload").eq("study_id", studyId).eq("kind", "full_text").eq("created_by", profile.id).limit(5000),
  ]);
  // Before 20270318090000_review_study_reports.sql, collections have no other_methods column: read them without it.
  const collections = collections0.error
    ? await supabase.from("reference_collections").select("id, name, in_review").eq("study_id", studyId).order("name")
    : collections0;
  const unavailable = !!(refs.error || collections.error || searches.error || screening.error || settings.error);
  const dual = unavailable ? null : await dualData(supabase, studyId, profile.id);
  const cols = (collections.data ?? []) as { id: string; name: string; in_review: boolean; other_methods?: boolean }[];
  // The labels of the records included at full text, for linking extra reports to their study.
  const includedIds = (screening.data ?? []).filter((d) => d.full_text === "include").map((d) => d.reference_id as string);
  const includedLabels: Record<string, string> = {};
  for (let i = 0; i < includedIds.length && i < 2000; i += 200) {
    const { data } = await supabase.from("study_references").select(SCREEN_DETAIL_COLUMNS).eq("study_id", studyId).in("id", includedIds.slice(i, i + 200));
    for (const row of (data ?? []) as (RefRow & { id: string })[]) { const d = screenDetail(row); includedLabels[row.id] = `${d.label}: ${d.title}`; }
  }

  const references: ScreenRef[] = refs.data.map((row) => ({ id: row.id, collectionId: row.collection_id ?? null }));
  const logged: LoggedSearch[] = (searches.data ?? []).map((s) => ({
    id: s.id as string, source: s.source as string, kind: s.kind as LoggedSearch["kind"], query: s.query as string, filters: (s.filters as string) ?? "",
    searchedOn: s.searched_on as string, resultsCount: s.results_count as number | null, recordsIdentified: s.records_identified as number | null, note: (s.note as string) ?? "",
  }));
  // Only suggestions made against the protocol's current criteria are shown. If the table is missing (migration not applied), none are.
  const key = criteriaKey(criteria);
  const suggestions: Record<string, Suggestion> = Object.fromEntries((suggested.data ?? []).filter((x) => x.criteria_key === key).map((x) => [x.reference_id as string, {
    referenceId: x.reference_id as string, suggestion: x.suggestion as Suggestion["suggestion"], reason: x.reason as string, criteria: (x.criteria as string[]) ?? [],
    quote: x.quote ? decodeCodes(x.quote as string) : null, ...(x.downgraded_from ? { downgradedFrom: x.downgraded_from as "include" | "exclude" } : {}),
  }]));
  const ftSuggestions: Record<string, FullTextSuggestion> = Object.fromEntries(((ftSaved.data ?? []) as { reference_id: string; payload: FullTextSuggestion & { criteriaKey?: string } }[])
    .filter((x) => x.payload?.criteriaKey === key).map((x) => { const { criteriaKey: _k, ...rest } = x.payload as FullTextSuggestion & { criteriaKey?: string; pdf?: unknown }; void _k; return [x.reference_id, rest]; }));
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
            otherCollections={collections0.error ? null : cols.filter((c) => c.other_methods).map((c) => c.id)} links={links} includedLabels={includedLabels}
            criteria={criteria} suggestions={suggestions} dual={dual} userId={profile.id} pdfs={pdfs} ftSuggestions={ftSuggestions}
            settings={{
              duplicates: (settings.data?.duplicates_removed as number) ?? 0, automation: (settings.data?.automation_removed as number) ?? 0, other: (settings.data?.other_removed as number) ?? 0,
            }}
          />
        )}
      </main>
    </div>
  );
}

type Db = Awaited<ReturnType<typeof createClient>>;
/**
 * Dual screening for the signed-in reviewer: whether it is on, and per record and stage the state, the reviewer's own vote and the
 * others' votes (shown only once the reviewer has voted or the record has its two votes, so screening stays blind). Agreement between
 * reviewers is worked out here from all the votes, so the browser gets the numbers but not the hidden votes. Null when the database
 * update that adds dual screening has not been applied.
 */
async function dualData(db: Db, studyId: string, userId: string): Promise<DualData | null> {
  const set = await db.from("study_review_settings").select("dual_screening").eq("study_id", studyId).maybeSingle();
  if (set.error) return null;
  const on = !!set.data?.dual_screening;
  const [votes, finals] = await Promise.all([
    allRows<{ reference_id: string; reviewer_id: string; stage: Stage; decision: string; reason: string; updated_at: string }>((from, to) =>
      db.from("reference_screening_votes").select("reference_id, reviewer_id, stage, decision, reason, updated_at").eq("study_id", studyId).order("updated_at").order("id").range(from, to)),
    allRows<{ reference_id: string; ta_resolved: boolean; ft_resolved: boolean }>((from, to) =>
      db.from("reference_screening").select("reference_id, ta_resolved, ft_resolved").eq("study_id", studyId).order("reference_id").range(from, to)),
  ]);
  if (votes.error || finals.error) return null;
  const resolved = new Map(finals.data.map((f) => [f.reference_id, f]));
  const byKey = new Map<string, Vote[]>();
  for (const v of votes.data) {
    const k = `${v.reference_id}:${v.stage}`;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k)!.push({ reviewerId: v.reviewer_id, decision: v.decision, reason: v.reason ?? "", updatedAt: v.updated_at });
  }
  const records: DualData["records"] = {};
  for (const [k, vs] of byKey) {
    const [ref, stage] = k.split(":") as [string, Stage];
    const r = resolved.get(ref);
    const isResolved = stage === "title_abstract" ? !!r?.ta_resolved : !!r?.ft_resolved;
    const mine = vs.find((v) => v.reviewerId === userId)?.decision ?? null;
    const shown = mine !== null || vs.length >= 2;
    records[k] = { state: isResolved ? "resolved" : consensus(vs).state, mine, votes: shown ? vs.map((v) => ({ reviewerId: v.reviewerId, decision: v.decision, reason: v.reason })) : [] };
  }
  const reviewerIds = [...new Set([userId, ...votes.data.map((v) => v.reviewer_id)])];
  const { data: people } = await db.from("profiles").select("id, full_name").in("id", reviewerIds);
  const names: Record<string, string> = Object.fromEntries((people ?? []).map((p) => [p.id as string, ((p.full_name as string) || "A reviewer").trim()]));
  const agreement = {
    title_abstract: pairAgreements(votes.data.filter((v) => v.stage === "title_abstract").map((v) => ({ referenceId: v.reference_id, reviewerId: v.reviewer_id, decision: v.decision }))),
    full_text: pairAgreements(votes.data.filter((v) => v.stage === "full_text").map((v) => ({ referenceId: v.reference_id, reviewerId: v.reviewer_id, decision: v.decision }))),
  };
  return { on, records, names, agreement };
}
