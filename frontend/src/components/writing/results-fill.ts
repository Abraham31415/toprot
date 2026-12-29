"use client";

import type { Editor } from "@tiptap/react";
import { DEFAULT_REPORT, formatCell } from "@/components/datastudio/result-view";
import { cleanPlaced, type Doc, type DocNode } from "@/lib/writing/doc";
import { linkedTableNode } from "@/lib/writing/linked-table";
import { isOutdated, planInsertions, resultKeysIn, type FillGroup } from "@/lib/writing/results-fill";
import { getLinkedTable, resultsByObjective, type ObjectiveResults } from "@/app/studies/[id]/writing/actions";
import { drawLinkedChart, updateLinkedFigures } from "./linked-figure";
import { updateLinkedTableCounts } from "./linked-table-dialog";
import { SKIP_TRACKING } from "./track-changes";

// The dissertation's results, kept in step with Data Studio (lib/writing/results-fill.ts). Run when a report opens and from Update:
// 1. linked tables and figures are brought up to date (a table edited here is kept, and marked if its result changed);
// 2. results linked to an objective that this document never had are placed in that objective's section;
// 3. AI drafts written from a result that has since been re-run are marked.
// Nothing the writer typed or edited is replaced, and one Undo takes back what this placed.

const fmt = (v: string | number | null, kind: string | undefined) => formatCell(v, kind, DEFAULT_REPORT);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export type FillOutcome = { text: string; changed: boolean; hasResults: boolean };

/** Top-level child `index` as a document position. */
function posOf(editor: Editor, index: number): number {
  let pos = 0;
  const doc = editor.state.doc;
  for (let k = 0; k < index && k < doc.childCount; k++) pos += doc.child(k).nodeSize;
  return pos;
}

/** The nodes for one result table: its bold title, the linked table, and its notes. */
async function tableNodes(studyId: string, analysisId: string, k: number): Promise<DocNode[] | null> {
  const r = await getLinkedTable(studyId, analysisId, k);
  if (!r.table) return null;
  return [
    { type: "paragraph", content: [{ type: "text", marks: [{ type: "bold" }], text: r.table.title }] },
    linkedTableNode(r.table, { analysisId: r.table.analysisId ?? analysisId, tableIndex: r.table.tableIndex ?? k }, fmt),
    ...(r.table.notes?.length ? [{ type: "paragraph", content: [{ type: "text", marks: [{ type: "italic" }], text: r.table.notes.join(" ") }] } as DocNode] : []),
  ];
}

export async function fillResults(studyId: string, editor: Editor, userId: string, manuscriptId: string, given?: ObjectiveResults): Promise<FillOutcome> {
  const data = given ?? await resultsByObjective(studyId).then((r) => ("error" in r ? null : r));
  if (!data || editor.isDestroyed) return { text: "", changed: false, hasResults: false };

  // 1. What is already placed, brought up to date.
  const tables = await updateLinkedTableCounts(studyId, editor);
  const figures = await updateLinkedFigures(studyId, editor, userId, manuscriptId);
  if (editor.isDestroyed) return { text: "", changed: false, hasResults: false };

  // 2. What is linked to an objective and not placed yet.
  const seriesOf = new Map<string, string>();
  for (const a of data.analyses) for (const id of a.runIds) seriesOf.set(id, a.key);
  const before = editor.getJSON() as Doc;
  const present = resultKeysIn(before, seriesOf);
  const recorded = new Set(cleanPlaced(before.attrs?.resultsPlaced));
  const fresh = (key: string) => !present.has(key) && !recorded.has(key);
  const groups: FillGroup[] = [];
  let failed = 0, placedTables = 0, placedFigures = 0;
  for (const o of data.objectives) {
    const g: FillGroup = { label: o.label, description: o.description, items: [] };
    for (const a of data.analyses.filter((x) => x.objectiveRef === o.ref)) {
      for (let k = 0; k < a.tables.length; k++) {
        const key = `t:${a.key}:${k}`;
        if (!fresh(key)) continue;
        const nodes = await tableNodes(studyId, a.id, k);
        if (nodes) { g.items.push({ key, nodes }); placedTables++; } else failed++;
      }
    }
    for (const c of data.charts.filter((x) => x.objectiveRef === o.ref)) {
      const key = `c:${c.id}`;
      if (!fresh(key)) continue;
      try {
        const d = await drawLinkedChart(studyId, c.id, userId, manuscriptId);
        if (d === "unchanged") continue;
        g.items.push({ key, nodes: [{ type: "figure", attrs: { path: d.path, width: d.width, height: d.height, caption: d.title, alt: d.title, linkedChart: c.id, chartVersion: d.version } }] });
        placedFigures++;
      } catch { failed++; }
    }
    groups.push(g);
  }
  if (editor.isDestroyed) return { text: "", changed: false, hasResults: false };

  // Planned on the document as it is now (the writer may have typed while results loaded), applied in one step.
  const now = editor.getJSON() as Doc;
  const plan = planInsertions(now, groups);
  let tr = editor.state.tr;
  for (const ins of plan.inserts) tr = tr.insert(posOf(editor, ins.index), ins.nodes.map((n) => editor.schema.nodeFromJSON(n)));
  // Remember every result this document has had, so one the writer removes stays removed.
  const all = [...new Set([...cleanPlaced(now.attrs?.resultsPlaced), ...resultKeysIn(now, seriesOf), ...plan.placed])];
  const changedPlaced = all.length !== cleanPlaced(now.attrs?.resultsPlaced).length;
  if (changedPlaced) tr = tr.setDocAttribute("resultsPlaced", all);

  // 3. Drafts written from a run that has since been replaced.
  const newest = new Set(data.analyses.map((a) => a.id));
  const known = new Set(seriesOf.keys());
  let outdated = 0;
  tr.doc.descendants((node, pos) => {
    if (node.type.name !== "aiDraft") return true;
    if (!node.attrs.outdated && isOutdated((node.attrs.analyses as string[]) ?? [], newest, known)) { tr = tr.setNodeMarkup(pos, undefined, { ...node.attrs, outdated: true }); outdated++; }
    return false;
  });
  if (plan.inserts.length || changedPlaced || outdated) editor.view.dispatch(tr.setMeta(SKIP_TRACKING, true));

  const placed = plan.noChapter ? 0 : placedTables + placedFigures;
  const parts = [
    placed && `placed ${[placedTables && plural(placedTables, "table"), placedFigures && plural(placedFigures, "figure")].filter(Boolean).join(" and ")} in the Results chapter, under ${plan.inserts.length === 1 ? "its objective" : "their objectives"}`,
    plan.noChapter && "found new results but no Results or Findings chapter to put them in (add a heading 1 named Results, or use Insert, Results by objective)",
    tables.updated && `updated ${plural(tables.updated, "table")}`,
    tables.keptChanged && `kept ${plural(tables.keptChanged, "table")} you edited, though ${tables.keptChanged === 1 ? "its result" : "their results"} changed (marked)`,
    figures.found && /drawn on newer data|deleted/.test(figures.text) && `figures: ${figures.text.replace(/\.$/, "")}`,
    outdated && `${plural(outdated, "AI draft")} marked because ${outdated === 1 ? "its" : "their"} results changed`,
    failed && `${failed} result${failed === 1 ? "" : "s"} could not be loaded`,
  ].filter(Boolean) as string[];
  const hasResults = data.analyses.some((a) => a.objectiveRef) || data.charts.some((c) => c.objectiveRef);
  return { text: parts.length ? `Results from Data Studio: ${parts.join("; ")}.` : "", changed: parts.length > 0, hasResults };
}
