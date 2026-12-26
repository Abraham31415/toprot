"use client";

import { createElement, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import type { Editor } from "@tiptap/react";
import { X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Chart, fitHeight, pngBlob } from "@/components/datastudio/chart";
import { buildChart, type ChartSpec } from "@/lib/datastudio/chart-builder";
import { DEFAULT_STYLE, type ChartStyle } from "@/lib/datastudio/chart-style";
import { loadDataset } from "@/app/studies/[id]/data/actions";
import { getChartSource, getResultChart, listLinkableCharts, type LinkableChart } from "@/app/studies/[id]/writing/actions";
import type { ChartData } from "@/lib/datastudio/engine/common";

// Linked figures (plan PR 42): a saved Data Studio chart drawn as a picture, so Word and PDF show exactly what the editor shows, that
// remembers its chart. "Update linked tables and figures" draws it again on the dataset's current version and keeps the caption.

type Drawn = { path: string; width: number; height: number; version: number; title: string };
export class ChartGone extends Error { name = "ChartGone"; }

/** Draws a saved chart on its dataset's current version and stores the picture with the manuscript's figures. */
export async function drawLinkedChart(studyId: string, chartId: string, userId: string, manuscriptId: string, skipIfVersion?: number): Promise<Drawn | "unchanged"> {
  const src = await getChartSource(studyId, chartId);
  if (!src.chart) throw new ChartGone(src.error ?? "That chart is no longer in Data Studio.");
  const saved = (src.chart.spec ?? {}) as { chart?: ChartSpec; style?: Partial<ChartStyle>; result?: { analysis_id: string; chart_index: number; chart_title?: string } };
  let data: ChartData, version: number;
  if (saved.result) {
    // A chart saved from an analysis result: drawn from the newest run of that analysis.
    const r = await getResultChart(studyId, saved.result.analysis_id, saved.result.chart_index, saved.result.chart_title);
    if (!r.chart) throw new ChartGone(r.error ?? "That analysis is no longer in Data Studio.");
    version = r.chart.version;
    if (skipIfVersion && skipIfVersion === version) return "unchanged";
    data = r.chart.data as ChartData;
  } else {
    const loaded = await loadDataset(studyId, src.chart.datasetId);
    if (!loaded.ok) throw new Error(loaded.error);
    version = Number(loaded.data.version.version_no) || 0;
    if (skipIfVersion && skipIfVersion === version) return "unchanged";
    if (!saved.chart) throw new Error("That chart's settings could not be read.");
    data = buildChart(saved.chart, loaded.data.dataset);
  }
  const style = { ...DEFAULT_STYLE, ...(saved.style ?? {}) };

  // Draw off screen, take the picture at twice the size for print, then clean up.
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;left:-10000px;top:0;width:auto;height:auto;";
  document.body.appendChild(host);
  const root = createRoot(host);
  let svg: SVGSVGElement | null = null;
  try {
    flushSync(() => root.render(createElement(Chart, { chart: data, style, responsive: false, ref: (el: SVGSVGElement | null) => { svg = el; } })));
    if (!svg) throw new Error("The chart could not be drawn.");
    const blob = await pngBlob(svg, style.width, style.height, 2);
    const path = `${userId}/${manuscriptId}/${crypto.randomUUID()}.png`;
    const { error } = await createClient().storage.from("manuscript-figures").upload(path, blob, { contentType: "image/png", upsert: false });
    if (error) throw new Error(/security|policy|exceed|size/i.test(error.message) ? "Could not store the figure: you may have reached the 50 MB figure limit." : "Could not store the figure. Try again.");
    return { path, width: style.width, height: fitHeight(svg, style.width, style.height), version, title: style.title || src.chart.title };
  } finally {
    root.unmount();
    host.remove();
  }
}

export function LinkedFigureDialog({ studyId, userId, manuscriptId, editor, onClose, onMessage }: {
  studyId: string; userId: string; manuscriptId: string; editor: Editor; onClose: () => void; onMessage: (m: string) => void;
}) {
  const [list, setList] = useState<LinkableChart[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    listLinkableCharts(studyId).then((r) => { if (!live) return; if (r.error) setError(r.error); else setList(r.charts ?? []); });
    return () => { live = false; };
  }, [studyId]);

  async function insert(c: LinkableChart) {
    setBusy(true); setError(null);
    try {
      const d = await drawLinkedChart(studyId, c.id, userId, manuscriptId);
      if (d === "unchanged") return;
      editor.chain().focus().insertContent({ type: "figure", attrs: { path: d.path, width: d.width, height: d.height, caption: d.title, alt: d.title, linkedChart: c.id, chartVersion: d.version } }).run();
      onMessage(`Inserted "${c.title}" from "${c.dataset}" (dataset version ${d.version}). It stays linked: use Update linked tables and figures to draw it again.`);
      onClose();
    } catch (e) { setError((e as Error).message || "The chart could not be drawn."); }
    finally { setBusy(false); }
  }

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="lf-title" className="fixed inset-0 z-50 flex items-start justify-center bg-navy/30 p-2 pt-16 sm:p-4 sm:pt-20">
      <div className="max-h-[75vh] w-full max-w-2xl overflow-y-auto rounded-lg bg-white p-4 shadow-xl sm:p-5">
        <div className="flex items-center justify-between">
          <h2 id="lf-title" className="text-base font-semibold text-navy">Insert a Data Studio chart</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded p-1 text-navy/60 hover:text-navy"><X className="h-4 w-4" /></button>
        </div>
        <p className="mt-1 text-sm text-navy/65">The figure stays linked to the saved chart and is drawn on the dataset&apos;s current version.</p>
        {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
        {busy && <p role="status" className="mt-3 text-sm text-navy/60">Drawing the chart...</p>}
        {!list && !error && <p className="mt-4 text-sm text-navy/60" role="status">Loading saved charts...</p>}
        {list && !list.length && <p className="mt-4 text-sm text-navy/60">No saved charts yet. In Data Studio, make a chart in Visualise and choose Save to project, or choose Save for Writing under a chart in an analysis result.</p>}
        <ul className="mt-3 divide-y divide-line">
          {(list ?? []).map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <span className="min-w-0">
                <span className="block text-sm font-medium text-navy">{c.title}</span>
                <span className="block text-xs text-navy/60">{c.dataset}{c.kind === "result_chart" ? " · from an analysis" : ""} · {new Date(c.createdAt).toLocaleDateString("en-GB")}</span>
              </span>
              <button type="button" disabled={busy} onClick={() => void insert(c)} className="rounded border border-navy/25 px-2 py-1 text-xs text-navy hover:border-cobalt disabled:opacity-50">Insert</button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** Draws every linked figure again where its dataset has a newer version. Returns a summary for the person. */
export async function updateLinkedFigures(studyId: string, editor: Editor, userId: string, manuscriptId: string): Promise<{ found: number; text: string }> {
  const found: { pos: number; chart: string; version: number }[] = [];
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === "figure" && typeof node.attrs.linkedChart === "string" && !node.attrs.linkLost) found.push({ pos, chart: node.attrs.linkedChart, version: Number(node.attrs.chartVersion) || 0 });
    return true;
  });
  if (!found.length) return { found: 0, text: "" };
  let updated = 0, same = 0, lost = 0, failed = 0, moved = 0;
  for (const f of found) {
    try {
      const d = await drawLinkedChart(studyId, f.chart, userId, manuscriptId, f.version);
      // The manuscript may have changed while the chart was drawn: only touch the figure if it is still where it was.
      const node = editor.state.doc.nodeAt(f.pos);
      if (!node || node.type.name !== "figure" || node.attrs.linkedChart !== f.chart) { moved++; continue; }
      if (d === "unchanged") { same++; continue; }
      editor.view.dispatch(editor.state.tr.setNodeMarkup(f.pos, undefined, { ...node.attrs, path: d.path, width: d.width, height: d.height, chartVersion: d.version }));
      updated++;
    } catch (e) {
      const node = editor.state.doc.nodeAt(f.pos);
      if (e instanceof ChartGone && node?.type.name === "figure" && node.attrs.linkedChart === f.chart) { editor.view.dispatch(editor.state.tr.setNodeMarkup(f.pos, undefined, { ...node.attrs, linkLost: true })); lost++; }
      else failed++;
    }
  }
  const parts = [
    updated && `${updated} figure${updated === 1 ? "" : "s"} drawn on newer data`,
    same && `${same} already up to date`,
    lost && `${lost} whose chart was deleted (left as it is and marked)`,
    failed && `${failed} that could not be drawn (left unchanged)`,
    moved && `${moved} left unchanged because the manuscript changed while drawing (update again)`,
  ].filter(Boolean);
  return { found: found.length, text: `${parts.join("; ")}.` };
}
