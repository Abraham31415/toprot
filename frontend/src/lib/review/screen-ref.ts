import { rowToRef, type RefRow } from "@/lib/refs/convert";
import { shortCitation } from "@/lib/literature/convert";

// A record as Screening shows it. The page sends only each record's id and collection (a review can hold tens of thousands of
// records), and the browser asks for the details of the records on screen.

export type ScreenRef = { id: string; collectionId: string | null };
export type ScreenDetail = { label: string; title: string; authors: string; journal: string; abstract: string; link: string };

export const SCREEN_DETAIL_COLUMNS = "id, doi, pmid, authors, author_details, title, journal, year, volume, issue, pages, abstract";
/** The most records whose details one request returns. */
export const SCREEN_DETAIL_MAX = 60;

export function screenDetail(row: RefRow): ScreenDetail {
  const r = rowToRef(row);
  const names = r.authors.map((a) => a.literal ?? [a.family, a.given?.replace(/[^A-Z]/g, "")].filter(Boolean).join(" ")).filter(Boolean);
  return {
    label: shortCitation(r.authors, r.year), title: r.title,
    authors: names.length > 6 ? `${names.slice(0, 6).join(", ")}, et al.` : names.join(", "),
    journal: [r.journal, r.year].filter(Boolean).join(" "), abstract: r.abstract ?? "",
    link: r.doi ? `https://doi.org/${r.doi}` : r.pmid ? `https://pubmed.ncbi.nlm.nih.gov/${r.pmid}/` : "",
  };
}
