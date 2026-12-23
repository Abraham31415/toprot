import type { SupabaseClient } from "@supabase/supabase-js";
import { rowToRef, type RefRow } from "@/lib/refs/convert";
import { shortCitation } from "@/lib/literature/convert";

// The studies a review includes: the records with a final full-text decision of include. Server only, read with the caller's session
// (row level security). Used by data extraction and risk of bias.

export type IncludedStudy = { id: string; label: string; title: string; year: number | null; link: string };

/** The included studies (full-text inclusions), sorted by author and year. */
export async function includedStudies(db: SupabaseClient, studyId: string): Promise<IncludedStudy[]> {
  const ids: string[] = [];
  for (let from = 0; from < 100_000; from += 1000) {
    const { data, error } = await db.from("reference_screening").select("reference_id").eq("study_id", studyId).eq("full_text", "include").order("reference_id").range(from, from + 999);
    if (error) break;
    ids.push(...(data ?? []).map((x) => x.reference_id as string));
    if (!data || data.length < 1000) break;
  }
  const out: IncludedStudy[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await db.from("study_references").select("id, doi, pmid, authors, author_details, title, journal, year, volume, issue, pages, url, display_order").eq("study_id", studyId).in("id", ids.slice(i, i + 200));
    for (const row of (data ?? []) as (RefRow & { id: string; display_order: number })[]) {
      const r = rowToRef(row);
      out.push({ id: row.id, label: shortCitation(r.authors, r.year), title: r.title, year: r.year ?? null, link: r.doi ? `https://doi.org/${r.doi}` : r.pmid ? `https://pubmed.ncbi.nlm.nih.gov/${r.pmid}/` : "" });
    }
  }
  return out.sort((x, y) => x.label.localeCompare(y.label) || x.id.localeCompare(y.id));
}
