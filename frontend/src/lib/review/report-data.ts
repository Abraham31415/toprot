import type { SupabaseClient } from "@supabase/supabase-js";
import { allRows } from "@/lib/supabase/all-rows";
import { rowToRef, type RefRow } from "@/lib/refs/convert";
import { shortCitation } from "@/lib/literature/convert";
import { formState } from "./extraction-server";
import { includedStudies, reportLinks } from "./included";
import { prismaCounts, reviewSetOf, type FullText, type PrismaCounts, type TitleAbstract } from "./prisma";
import { plotRows, summarySvg, toolById, trafficLightSvg, TOOLS } from "./rob";
import type { ReviewTable, ReviewTableId } from "./report-data-ids";
import { analysisFacts, cleanDomains, cleanUpgrades, sofTable, type AnalysisFacts, type GradeOutcome, type Importance } from "./grade";

export type { ReviewTable, ReviewTableId } from "./report-data-ids";

// The review's report tables and figures, built from the review itself each time they are asked for, so the manuscript can place them
// and "Update linked tables and figures" refreshes them: the characteristics of the included studies, the reports excluded at full text
// with reasons, the Summary of findings, the PRISMA diagram and the risk of bias plots.

/** At most this many extraction fields become columns of the characteristics table. */
const MAX_FIELD_COLUMNS = 8;

/** Included studies with their study-level extraction fields (the agreed data when two people extract). */
export async function includedTable(db: SupabaseClient, studyId: string): Promise<ReviewTable> {
  const [studies, form] = await Promise.all([includedStudies(db, studyId), formState(db, studyId)]);
  const fields = (form?.fields ?? []).filter((f) => !f.perOutcome).slice(0, MAX_FIELD_COLUMNS);
  const values = new Map<string, Record<string, unknown>>();
  if (fields.length && studies.length) {
    const ids = studies.map((s) => s.id);
    for (let i = 0; i < ids.length; i += 200) {
      let res = await db.from("review_extraction_records").select("reference_id, values, reviewer_id").eq("study_id", studyId).in("reference_id", ids.slice(i, i + 200));
      if (res.error) res = await db.from("review_extraction_records").select("reference_id, values").eq("study_id", studyId).in("reference_id", ids.slice(i, i + 200)) as typeof res;
      for (const r of (res.data ?? []) as { reference_id: string; values: Record<string, unknown>; reviewer_id?: string | null }[]) if (!r.reviewer_id) values.set(r.reference_id, r.values ?? {});
    }
  }
  const anyOther = studies.some((s) => s.reports.length);
  return {
    title: "Characteristics of included studies",
    columns: ["Study", ...fields.map((f) => f.label), ...(anyOther ? ["Other reports"] : [])],
    rows: studies.map((s) => [s.label, ...fields.map((f) => { const v = values.get(s.id)?.[f.key]; return v === undefined || v === null ? "" : String(v); }), ...(anyOther ? [s.reports.map((r) => r.label).join("; ")] : [])]),
    notes: studies.length ? undefined : ["No studies are included at full text yet."],
  };
}

/** Reports excluded at full text, each with its reason, as PRISMA 2020 item 16b and the Cochrane Handbook ask. */
export async function excludedTable(db: SupabaseClient, studyId: string): Promise<ReviewTable> {
  const { data } = await allRows<{ reference_id: string; exclusion_reason: string | null }>((from, to) =>
    db.from("reference_screening").select("reference_id, exclusion_reason").eq("study_id", studyId).eq("full_text", "exclude").order("reference_id").range(from, to));
  const reason = new Map(data.map((r) => [r.reference_id, r.exclusion_reason ?? ""]));
  const ids = [...reason.keys()];
  const rows: { label: string; title: string; reason: string }[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const { data: refs } = await db.from("study_references").select("id, doi, pmid, authors, author_details, title, journal, year, volume, issue, pages, url").eq("study_id", studyId).in("id", ids.slice(i, i + 200));
    for (const row of (refs ?? []) as (RefRow & { id: string })[]) { const r = rowToRef(row); rows.push({ label: shortCitation(r.authors, r.year), title: r.title, reason: reason.get(row.id) || "No reason recorded" }); }
  }
  rows.sort((a, b) => a.label.localeCompare(b.label) || a.title.localeCompare(b.title));
  return { title: "Studies excluded at full text", columns: ["Study", "Title", "Reason for exclusion"], rows: rows.map((r) => [r.label, r.title, r.reason]), notes: rows.length ? undefined : ["No reports have been excluded at full text."] };
}

/** The PRISMA 2020 counts, as the Search and screening page draws them. */
export async function prismaFor(db: SupabaseClient, studyId: string): Promise<PrismaCounts | null> {
  const [refs, collections0, searches, screening, settings, links] = await Promise.all([
    allRows<{ id: string; collection_id: string | null }>((from, to) => db.from("study_references").select("id, collection_id").eq("study_id", studyId).order("id").range(from, to)),
    db.from("reference_collections").select("id, in_review, other_methods").eq("study_id", studyId),
    db.from("study_searches").select("source, kind, results_count, records_identified").eq("study_id", studyId),
    allRows<{ reference_id: string; title_abstract: string | null; full_text: string | null; exclusion_reason: string | null }>((from, to) => db.from("reference_screening").select("reference_id, title_abstract, full_text, exclusion_reason").eq("study_id", studyId).order("reference_id").range(from, to)),
    db.from("study_review_settings").select("duplicates_removed, automation_removed, other_removed").eq("study_id", studyId).maybeSingle(),
    reportLinks(db, studyId),
  ]);
  const collections = collections0.error ? await db.from("reference_collections").select("id, in_review").eq("study_id", studyId) : collections0;
  if (refs.error || collections.error || searches.error || screening.error) return null;
  const cols = (collections.data ?? []) as { id: string; in_review: boolean; other_methods?: boolean }[];
  const set = reviewSetOf(refs.data.map((r) => ({ id: r.id, collectionId: r.collection_id })), cols.filter((c) => c.in_review).map((c) => c.id));
  const setIds = new Set(set.map((r) => r.id));
  const other = new Set(cols.filter((c) => c.other_methods).map((c) => c.id));
  const otherIds = new Set(set.filter((r) => r.collectionId && other.has(r.collectionId)).map((r) => r.id));
  const s = settings.data as { duplicates_removed?: number; automation_removed?: number; other_removed?: number } | null;
  return prismaCounts(
    (searches.data ?? []).map((x) => ({ source: x.source as string, kind: x.kind as "database" | "register" | "other", recordsIdentified: x.records_identified as number | null, resultsCount: x.results_count as number | null })),
    screening.data.filter((d) => setIds.has(d.reference_id)).map((d) => ({ referenceId: d.reference_id, titleAbstract: d.title_abstract as TitleAbstract | null, fullText: d.full_text as FullText | null, reason: d.exclusion_reason ?? "" })),
    { duplicates: s?.duplicates_removed ?? 0, automation: s?.automation_removed ?? 0, other: s?.other_removed ?? 0 }, set.length,
    { otherIds, otherSetSize: otherIds.size, links },
  );
}

/** The risk of bias plots (traffic-light and summary) for each tool used, from the agreed assessments of included studies. */
export async function robPlots(db: SupabaseClient, studyId: string): Promise<{ tool: string; name: string; traffic: string; summary: string }[]> {
  const [studies, res0] = await Promise.all([
    includedStudies(db, studyId),
    db.from("review_rob_assessments").select("reference_id, tool, outcome, answers, overall, reviewer_id").eq("study_id", studyId).order("updated_at").limit(5000),
  ]);
  const res = res0.error ? await db.from("review_rob_assessments").select("reference_id, tool, outcome, answers, overall").eq("study_id", studyId).order("updated_at").limit(5000) : res0;
  const label = new Map(studies.map((s) => [s.id, s.label]));
  const rows = ((res.data ?? []) as { reference_id: string; tool: string; outcome: string; answers: unknown; overall: string | null; reviewer_id?: string | null }[]).filter((r) => !r.reviewer_id && label.has(r.reference_id));
  return TOOLS.flatMap((t) => {
    const mine = rows.filter((r) => r.tool === t.id);
    if (!mine.length) return [];
    const data = plotRows(t, mine.map((a) => ({ label: `${label.get(a.reference_id)}${a.outcome ? ` (${a.outcome})` : ""}`, answers: a.answers, overall: a.overall })));
    return [{ tool: t.id, name: t.name, traffic: trafficLightSvg(t, data), summary: summarySvg(t, data) }];
  });
}
export const robToolName = (id: string) => toolById(id)?.name ?? id;

export type GradeRow = {
  id: string; name: string; importance: string; start: string; domains: unknown; upgrades: unknown; analysis_id: string | null;
  assumed_risk: number | null; participants: number | null; studies: number | null; effect_note: string | null; comments: string | null;
};
export const GRADE_COLUMNS = "id, name, importance, start, domains, upgrades, analysis_id, assumed_risk, participants, studies, effect_note, comments";
export function gradeOutcome(r: GradeRow): GradeOutcome {
  return {
    id: r.id, name: r.name, importance: (["critical", "important", "limited"].includes(r.importance) ? r.importance : "critical") as Importance, start: r.start === "low" ? "low" : "high",
    domains: cleanDomains(r.domains), upgrades: cleanUpgrades(r.upgrades), analysisId: r.analysis_id, assumedRisk: r.assumed_risk === null ? null : Number(r.assumed_risk),
    participants: r.participants, studies: r.studies, effectNote: r.effect_note ?? "", comments: r.comments ?? "",
  };
}

/** The review's GRADE outcomes and the facts from the saved meta-analyses they point to. Null when the table is not there yet. */
export async function gradeData(db: SupabaseClient, studyId: string): Promise<{ outcomes: GradeOutcome[]; facts: Record<string, AnalysisFacts> } | null> {
  const { data, error } = await db.from("review_grade_outcomes").select(GRADE_COLUMNS).eq("study_id", studyId).order("display_order").order("created_at");
  if (error) return null;
  const outcomes = ((data ?? []) as GradeRow[]).map(gradeOutcome);
  const ids = [...new Set(outcomes.map((o) => o.analysisId).filter((x): x is string => !!x))];
  const facts: Record<string, AnalysisFacts> = {};
  if (ids.length) {
    const { data: rows } = await db.from("ds_analyses").select("id, title, config, result").eq("study_id", studyId).in("id", ids);
    for (const r of (rows ?? []) as { id: string; title: string; config: unknown; result: unknown }[]) facts[r.id] = analysisFacts(r);
  }
  return { outcomes, facts };
}

export async function sofFor(db: SupabaseClient, studyId: string): Promise<ReviewTable> {
  const g = await gradeData(db, studyId);
  if (!g) return { title: "Summary of findings", columns: ["Outcome"], rows: [], notes: ["Certainty of evidence needs a database update that has not been applied yet (20270320090000_review_grade.sql)."] };
  return sofTable(g.outcomes, g.facts);
}

export async function reviewTable(db: SupabaseClient, studyId: string, id: ReviewTableId): Promise<ReviewTable> {
  return id === "included" ? includedTable(db, studyId) : id === "excluded" ? excludedTable(db, studyId) : sofFor(db, studyId);
}
