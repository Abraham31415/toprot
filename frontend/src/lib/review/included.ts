import type { SupabaseClient } from "@supabase/supabase-js";
import { rowToRef, type RefRow } from "@/lib/refs/convert";
import { shortCitation } from "@/lib/literature/convert";
import { allRows } from "@/lib/supabase/all-rows";
import { mainReportOf } from "./prisma";

// The studies a review includes: the records with a final full-text decision of include, with extra reports of the same study (linked
// on the Screening tab) gathered under the study's main report. Server only, read with the caller's session (row level security).
// Used by data extraction and risk of bias, which work on studies, not papers.

export type IncludedReport = { id: string; label: string; title: string };
export type IncludedStudy = { id: string; label: string; title: string; year: number | null; link: string; reports: IncludedReport[] };

/** Report links of a review: report id to the main report of its study. Empty when the links table is not there yet. */
export async function reportLinks(db: SupabaseClient, studyId: string): Promise<Record<string, string>> {
  const { data, error } = await allRows<{ reference_id: string; main_reference_id: string }>((from, to) =>
    db.from("review_report_links").select("reference_id, main_reference_id").eq("study_id", studyId).order("reference_id").range(from, to));
  if (error) return {};
  return Object.fromEntries(data.map((l) => [l.reference_id, l.main_reference_id]));
}

/** The included studies (full-text inclusions), each with its extra reports, sorted by author and year. */
export async function includedStudies(db: SupabaseClient, studyId: string): Promise<IncludedStudy[]> {
  const [{ data: rows }, links] = await Promise.all([
    allRows<{ reference_id: string }>((from, to) => db.from("reference_screening").select("reference_id").eq("study_id", studyId).eq("full_text", "include").order("reference_id").range(from, to)),
    reportLinks(db, studyId),
  ]);
  const ids = rows.map((x) => x.reference_id);
  const all: (IncludedReport & { year: number | null; link: string })[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await db.from("study_references").select("id, doi, pmid, authors, author_details, title, journal, year, volume, issue, pages, url, display_order").eq("study_id", studyId).in("id", ids.slice(i, i + 200));
    for (const row of (data ?? []) as (RefRow & { id: string; display_order: number })[]) {
      const r = rowToRef(row);
      all.push({ id: row.id, label: shortCitation(r.authors, r.year), title: r.title, year: r.year ?? null, link: r.doi ? `https://doi.org/${r.doi}` : r.pmid ? `https://pubmed.ncbi.nlm.nih.gov/${r.pmid}/` : "" });
    }
  }
  // A report counts under its study's main report when that report is included too; otherwise it stands as a study of its own.
  const included = new Set(all.map((r) => r.id));
  const mainOf = (id: string) => { const m = mainReportOf(id, links); return m !== id && included.has(m) ? m : id; };
  const studies = new Map<string, IncludedStudy>();
  for (const r of all) if (mainOf(r.id) === r.id) studies.set(r.id, { id: r.id, label: r.label, title: r.title, year: r.year, link: r.link, reports: [] });
  for (const r of all) { const m = mainOf(r.id); if (m !== r.id) studies.get(m)?.reports.push({ id: r.id, label: r.label, title: r.title }); }
  for (const s of studies.values()) s.reports.sort((x, y) => x.label.localeCompare(y.label));
  return [...studies.values()].sort((x, y) => x.label.localeCompare(y.label) || x.id.localeCompare(y.id));
}
