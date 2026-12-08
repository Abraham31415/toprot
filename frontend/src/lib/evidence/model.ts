import { EVIDENCE_COLUMNS } from "@/lib/literature/convert";
import { shortCitation } from "@/lib/literature/convert";
import { toCsv } from "@/lib/builders/instruments";
import { rowToRef, type RefRow } from "@/lib/refs/convert";

// The project's evidence table: one row per saved reference, holding the researcher's own reading notes in fixed columns.
// Nothing here summarises a paper. The only value ever filled in for the researcher is PubMed's own publication type, offered as a
// design hint when a record is saved from PubMed, and it can be changed like any other cell.

export { EVIDENCE_COLUMNS };
export type EvidenceColumn = (typeof EVIDENCE_COLUMNS)[number]["id"];
export type Cells = Partial<Record<EvidenceColumn, string>>;

export const MAX_CELL = 4000;
export const MAX_ROWS = 500;
const IDS = new Set<string>(EVIDENCE_COLUMNS.map((c) => c.id));

export const isColumn = (v: unknown): v is EvidenceColumn => typeof v === "string" && IDS.has(v);

/** Keeps known columns with text values, trimmed to the cell limit. Empty cells are dropped. Matches the database check. */
export function cleanCells(input: unknown): Cells {
  const out: Cells = {};
  if (typeof input !== "object" || input === null || Array.isArray(input)) return out;
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (!isColumn(k) || typeof v !== "string") continue;
    const t = v.replace(/\r\n?/g, "\n").trim().slice(0, MAX_CELL);
    if (t) out[k] = t;
  }
  return out;
}

/** PubMed's own publication types, without the generic ones, as a starting point for the design column. */
export function designHint(publicationTypes: string[] | undefined): string {
  return (publicationTypes ?? []).filter((t) => !/^(Journal Article|Research Support|English Abstract)/i.test(t)).join("; ").slice(0, 300);
}

export type EvidenceRowData = { id: string; referenceId: string; order: number; cells: Cells; updatedAt: string };
export type EvidenceRef = { id: string; label: string; title: string; journal: string; year: string; link: string };

export function evidenceRefFor(row: RefRow & { id: string }): EvidenceRef {
  const r = rowToRef(row);
  return {
    id: row.id, label: shortCitation(r.authors, r.year), title: r.title, journal: r.journal ?? "", year: r.year ? String(r.year) : "",
    link: r.doi ? `https://doi.org/${r.doi}` : r.pmid ? `https://pubmed.ncbi.nlm.nih.gov/${r.pmid}/` : r.url ?? "",
  };
}

export function evidenceTableCsv(rows: EvidenceRowData[], refs: Map<string, EvidenceRef>): string {
  return toCsv(
    ["Study", "Title", "Journal", "Year", "Link", ...EVIDENCE_COLUMNS.map((c) => c.label)],
    rows.map((r) => { const ref = refs.get(r.referenceId); return [ref?.label ?? "", ref?.title ?? "", ref?.journal ?? "", ref?.year ?? "", ref?.link ?? "", ...EVIDENCE_COLUMNS.map((c) => r.cells[c.id] ?? "")]; }),
  );
}

/** A one-line summary of a reference's notes for the writing panel: findings first, then design and population. */
export function notesSummary(cells: Cells | undefined): string {
  if (!cells) return "";
  return [cells.findings, cells.design, cells.population].filter(Boolean).join(" · ");
}
