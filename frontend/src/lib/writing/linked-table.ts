import type { DocNode } from "./doc";
import { textHash } from "./protocol-blocks";

// Linked tables: a Data Studio result table placed in a manuscript as an ordinary table that remembers where it came from (the saved
// analysis and which of its tables). The numbers are copied in, formatted, so the manuscript exports and prints like any other table;
// "Update linked tables" replaces them from the saved analysis again. Nothing is recomputed here and nothing is typed in by hand.

export type LinkSource = { analysisId: string; tableIndex: number };
export type SourceTable = { title: string; columns: string[]; rows: (string | number | null)[][]; kinds?: string[]; notes?: string[] };

const text = (t: string): DocNode[] => (t ? [{ type: "text", text: t }] : []);
const cell = (type: "tableHeader" | "tableCell", t: string): DocNode => ({ type, attrs: { colspan: 1, rowspan: 1 }, content: [{ type: "paragraph", content: text(t) }] });

/** Builds the manuscript table for a Data Studio table. `format` turns each stored value into text (the reporting style). */
export function linkedTableNode(t: SourceTable, link: LinkSource, format: (value: string | number | null, kind: string | undefined) => string): DocNode {
  const header: DocNode = { type: "tableRow", content: t.columns.map((c) => cell("tableHeader", c)) };
  const body: DocNode[] = t.rows.map((r) => ({ type: "tableRow", content: t.columns.map((_, k) => cell("tableCell", format(r[k] ?? null, t.kinds?.[k]))) }));
  const table: DocNode = { type: "table", attrs: { linkedAnalysis: link.analysisId, linkedTable: link.tableIndex }, content: [header, ...body] };
  table.attrs!.linkedHash = tableHash(table);
  return table;
}

/** The text of a table, cell by cell, so an edit to any cell (or an added or removed row or column) changes it. */
export function tableText(table: { content?: DocNode[] }): string {
  const text = (n: DocNode): string => (n.type === "text" ? n.text ?? "" : (n.content ?? []).map(text).join(" "));
  return (table.content ?? []).map((row) => (row.content ?? []).map((c) => text(c).replace(/\s+/g, " ").trim()).join("|")).join("\n");
}

/** A short hash of a table's text: kept on a linked table so an edit made in the manuscript is noticed (and never overwritten). */
export const tableHash = (table: { content?: DocNode[] }): string => textHash(tableText(table));

/**
 * What updating a linked table may do. Without a hash (placed before hashes were kept) or unedited: take the fresh table. Edited here:
 * keep the writer's table, and mark it when the result itself has changed since it was placed.
 */
export function tableUpdate(current: DocNode, fresh: DocNode): "replace" | "same" | "kept" | "kept_changed" {
  const placed = typeof current.attrs?.linkedHash === "string" ? (current.attrs.linkedHash as string) : null;
  const now = tableHash(current), next = String(fresh.attrs?.linkedHash ?? tableHash(fresh));
  if (!placed || now === placed) return now === next && placed === next && !current.attrs?.linkChanged ? "same" : "replace";
  return next === placed ? "kept" : "kept_changed";
}

/** Every linked table in a document, with its position among the document's top-level blocks. */
export function findLinkedTables(doc: { content: DocNode[] }): { index: number; link: LinkSource }[] {
  const out: { index: number; link: LinkSource }[] = [];
  doc.content.forEach((n, index) => {
    const a = n.attrs ?? {};
    if (n.type === "table" && typeof a.linkedAnalysis === "string" && Number.isInteger(a.linkedTable)) out.push({ index, link: { analysisId: a.linkedAnalysis, tableIndex: a.linkedTable as number } });
  });
  return out;
}

/** The analysis ids a document links to, for checking that they still exist. */
export function linkedAnalysisIds(doc: { content: DocNode[] }): string[] {
  return [...new Set(findLinkedTables(doc).map((x) => x.link.analysisId))];
}
