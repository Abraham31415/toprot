import { EVIDENCE_COLUMNS } from "@/lib/literature/convert";
import { shortCitation } from "@/lib/literature/convert";
import { toCsv } from "@/lib/builders/instruments";
import { rowToRef, type RefRow } from "@/lib/refs/convert";

// The project's evidence table: one row per saved reference, holding the researcher's own reading notes in fixed columns and in any
// columns the project has added (study_evidence_columns).
// Nothing here summarises a paper. The only value ever filled in for the researcher is PubMed's own publication type, offered as a
// design hint when a record is saved from PubMed, and it can be changed like any other cell.

export { EVIDENCE_COLUMNS };
export type EvidenceColumn = (typeof EVIDENCE_COLUMNS)[number]["id"];
/** The key of a column the project added. */
export type CustomKey = `c_${string}`;
export type ColumnId = EvidenceColumn | CustomKey;
export type Cells = Partial<Record<EvidenceColumn, string>> & { [k: CustomKey]: string | undefined };
/** A column as shown: a fixed one, or an added one with what to look for. */
export type Column = { id: ColumnId; label: string; help?: string };
export type CustomColumn = { id: CustomKey; label: string; help: string };

export const MAX_COLUMNS = 10;
export const MAX_LABEL = 80;
export const MAX_HELP = 300;

export const MAX_CELL = 4000;
export const MAX_ROWS = 500;
const IDS = new Set<string>(EVIDENCE_COLUMNS.map((c) => c.id));

const CUSTOM_KEY = /^c_[a-z0-9]{8}$/;
export const isCustomKey = (v: unknown): v is CustomKey => typeof v === "string" && CUSTOM_KEY.test(v);

/** Every column of a project's table, in order: the fixed ones, the project's own, then Notes. */
export function allColumns(custom: CustomColumn[]): Column[] {
  return [...EVIDENCE_COLUMNS.filter((c) => c.id !== "notes"), ...custom, ...EVIDENCE_COLUMNS.filter((c) => c.id === "notes")];
}

/** Added columns as the database returns them. Anything unreadable is left out. */
export function customColumns(rows: unknown): CustomColumn[] {
  return (Array.isArray(rows) ? rows : []).flatMap((r) => (isCustomKey(r?.key) && typeof r.label === "string" ? [{ id: r.key, label: r.label, help: typeof r.help === "string" ? r.help : "" }] : []));
}

/** A column name and what to look for, as typed, tidied; or why it cannot be used. */
export function cleanColumn(label: unknown, help: unknown, existing: Column[], self?: string): { ok: true; label: string; help: string } | { ok: false; error: string } {
  const one = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
  const name = one(label, MAX_LABEL);
  if (!name) return { ok: false, error: "Give the column a name." };
  if (existing.some((c) => c.id !== self && c.label.toLowerCase() === name.toLowerCase())) return { ok: false, error: `The table already has a column called "${name}".` };
  return { ok: true, label: name, help: one(help, MAX_HELP) };
}

export const isColumn = (v: unknown): v is EvidenceColumn => typeof v === "string" && IDS.has(v);

/** Labels some sources give almost every paper. They say nothing about the design, so a cell holding only these still counts as empty. */
const FORMAT_ONLY = new Set(["research-article", "journal article", "journal-article", "article", "other", "preprint", "research article"]);
/** Whether a cell has nothing of use in it yet. */
export function isBlank(column: string, text: string | undefined): boolean {
  const t = text?.trim() ?? "";
  return !t || (column === "design" && t.split(";").every((x) => FORMAT_ONLY.has(x.trim().toLowerCase())));
}

/** Keeps fixed and added columns with text values, trimmed to the cell limit. Empty cells are dropped. Matches the database check. */
export function cleanCells(input: unknown): Cells {
  const out: Cells = {};
  if (typeof input !== "object" || input === null || Array.isArray(input)) return out;
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if ((!isColumn(k) && !isCustomKey(k)) || typeof v !== "string") continue;
    const t = v.replace(/\r\n?/g, "\n").trim().slice(0, MAX_CELL);
    if (t) out[k] = t;
  }
  return out;
}

/** PubMed's own publication types, without the generic ones, as a starting point for the design column. */
export function designHint(publicationTypes: string[] | undefined): string {
  return (publicationTypes ?? []).filter((t) => !/^(Journal Article|Research Support|English Abstract)/i.test(t) && !FORMAT_ONLY.has(t.trim().toLowerCase())).join("; ").slice(0, 300);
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

export function evidenceTableCsv(rows: EvidenceRowData[], refs: Map<string, EvidenceRef>, columns: Column[] = [...EVIDENCE_COLUMNS]): string {
  return toCsv(
    ["Study", "Title", "Journal", "Year", "Link", ...columns.map((c) => c.label)],
    rows.map((r) => { const ref = refs.get(r.referenceId); return [ref?.label ?? "", ref?.title ?? "", ref?.journal ?? "", ref?.year ?? "", ref?.link ?? "", ...columns.map((c) => r.cells[c.id] ?? "")]; }),
  );
}

/** A one-line summary of a reference's notes for the writing panel: findings first, then design and population. */
export function notesSummary(cells: Cells | undefined): string {
  if (!cells) return "";
  return [cells.findings, cells.design, cells.population].filter(Boolean).join(" · ");
}
