"use client";

import { useEffect, useState } from "react";
import type { Editor } from "@tiptap/react";
import { X } from "lucide-react";
import { DEFAULT_REPORT, formatCell } from "@/components/datastudio/result-view";
import { linkedTableNode } from "@/lib/writing/linked-table";
import { objectiveHeading } from "@/lib/writing/report-sections";
import type { DocNode } from "@/lib/writing/doc";
import { amendmentsAndDeviations, getLinkedTable, resultsByObjective, type ObjectiveResults } from "@/app/studies/[id]/writing/actions";
import { drawLinkedChart } from "./linked-figure";

// Results by objective (plan PR 43): for each of the protocol's objectives, a heading followed by the saved Data Studio tables and
// charts linked to it, placed as linked tables and figures so "Update linked tables and figures" keeps them current.

const fmt = (v: string | number | null, kind: string | undefined) => formatCell(v, kind, DEFAULT_REPORT);
const OTHER = "__other__";

export function ResultsByObjectiveDialog({ studyId, userId, manuscriptId, editor, onClose, onMessage }: {
  studyId: string; userId: string; manuscriptId: string; editor: Editor; onClose: () => void; onMessage: (m: string) => void;
}) {
  const [data, setData] = useState<ObjectiveResults | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    resultsByObjective(studyId).then((r) => { if (!live) return; if ("error" in r) setError(r.error); else setData(r); });
    return () => { live = false; };
  }, [studyId]);

  const groups = data ? [
    ...data.objectives.map((o) => ({ key: o.ref, heading: objectiveHeading(o.label, o.description), label: o.label, description: o.description })),
    { key: OTHER, heading: { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Other results" }] } as DocNode, label: "Not linked to an objective", description: "" },
  ].map((g) => ({
    ...g,
    analyses: data.analyses.filter((a) => (g.key === OTHER ? !a.objectiveRef || !data.objectives.some((o) => o.ref === a.objectiveRef) : a.objectiveRef === g.key)),
    charts: data.charts.filter((c) => (g.key === OTHER ? !c.objectiveRef || !data.objectives.some((o) => o.ref === c.objectiveRef) : c.objectiveRef === g.key)),
  })).filter((g) => g.key !== OTHER || g.analyses.length || g.charts.length) : [];

  async function place(keys: string[]) {
    setBusy(keys.length > 1 ? "all" : keys[0]); setError(null);
    const nodes: DocNode[] = [];
    let tables = 0, figures = 0, failed = 0;
    try {
      for (const g of groups.filter((x) => keys.includes(x.key))) {
        nodes.push(g.heading);
        for (const a of g.analyses) {
          for (let k = 0; k < a.tables.length; k++) {
            const r = await getLinkedTable(studyId, a.id, k);
            if (!r.table) { failed++; continue; }
            nodes.push({ type: "paragraph", content: [{ type: "text", marks: [{ type: "bold" }], text: r.table.title }] }, linkedTableNode(r.table, { analysisId: r.table.analysisId ?? a.id, tableIndex: r.table.tableIndex ?? k }, fmt));
            if (r.table.notes?.length) nodes.push({ type: "paragraph", content: [{ type: "text", marks: [{ type: "italic" }], text: r.table.notes.join(" ") }] });
            tables++;
          }
        }
        for (const c of g.charts) {
          try {
            const d = await drawLinkedChart(studyId, c.id, userId, manuscriptId);
            if (d !== "unchanged") { nodes.push({ type: "figure", attrs: { path: d.path, width: d.width, height: d.height, caption: d.title, alt: d.title, linkedChart: c.id, chartVersion: d.version } }); figures++; }
          } catch { failed++; }
        }
        if (!g.analyses.length && !g.charts.length) nodes.push({ type: "paragraph" });
      }
      editor.chain().focus().insertContent(nodes).run();
      onMessage(`Placed ${tables} linked table${tables === 1 ? "" : "s"} and ${figures} linked figure${figures === 1 ? "" : "s"}${failed ? `; ${failed} could not be loaded` : ""}. Describe each result in your own words.`);
      onClose();
    } catch (e) { setError((e as Error).message || "The results could not be placed."); }
    finally { setBusy(null); }
  }

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="rbo-title" className="fixed inset-0 z-50 flex items-start justify-center bg-navy/30 p-2 pt-16 sm:p-4 sm:pt-20">
      <div className="max-h-[75vh] w-full max-w-2xl overflow-y-auto rounded-lg bg-white p-4 shadow-xl sm:p-5">
        <div className="flex items-center justify-between">
          <h2 id="rbo-title" className="text-base font-semibold text-navy">Results by objective</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded p-1 text-navy/60 hover:text-navy"><X className="h-4 w-4" /></button>
        </div>
        <p className="mt-1 text-sm text-navy/65">Places each objective as a heading with the saved tables and charts linked to it, at the cursor. Link results to objectives in Data Studio.</p>
        {data?.basis && data.basis.basis !== "approved" && <p className="mt-2 text-xs text-amber-800">Objectives come from protocol version {data.basis.version}. No version is marked REC-approved yet.</p>}
        {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
        {!data && !error && <p className="mt-4 text-sm text-navy/60" role="status">Loading...</p>}
        {data && !data.objectives.length && <p className="mt-4 text-sm text-navy/60">The protocol has no objectives yet.</p>}
        {busy && <p role="status" className="mt-3 text-sm text-navy/60">Placing results...</p>}
        <ul className="mt-3 divide-y divide-line">
          {groups.map((g) => (
            <li key={g.key} className="flex flex-wrap items-start justify-between gap-2 py-3">
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-navy">{g.label}</span>
                {g.description && <span className="block text-xs text-navy/70">{g.description}</span>}
                <span className="block text-xs text-navy/55">{g.analyses.reduce((n, a) => n + a.tables.length, 0)} tables, {g.charts.length} charts</span>
              </span>
              <button type="button" disabled={!!busy} onClick={() => void place([g.key])} className="rounded border border-navy/25 px-2 py-1 text-xs text-navy hover:border-cobalt disabled:opacity-50">Place</button>
            </li>
          ))}
        </ul>
        {groups.length > 1 && (
          <button type="button" disabled={!!busy} onClick={() => void place(groups.map((g) => g.key))} className="mt-3 w-full rounded-md bg-cobalt px-3 py-2 text-sm font-medium text-white hover:bg-cobalt-dark disabled:opacity-50 sm:w-auto">Place every objective</button>
        )}
      </div>
    </div>
  );
}

/** Places the final report's content (sample size, amendments, deviations) at the cursor. */
export async function placeAmendments(studyId: string, editor: Editor): Promise<string> {
  const r = await amendmentsAndDeviations(studyId);
  if (!r.nodes) return r.error ?? "The amendments and deviations could not be loaded.";
  editor.chain().focus().insertContent(r.nodes).run();
  return "Placed the project's amendments and deviations. Explain each one and its effect on the results.";
}
