"use client";

import { useMemo, type ReactNode } from "react";
import { AlertTriangle, BarChart3, Check, ExternalLink, Loader2 } from "lucide-react";
import { FloatingPanel, type PanelView } from "@/components/ds/floating-panel";
import { buildChart, type ChartSpec } from "@/lib/datastudio/chart-builder";
import type { Dataset } from "@/lib/datastudio/types";
import { Chart } from "./chart";

/** One analysis or figure shown in the panel: while it runs, then its result. */
export type RunItem = {
  id: string; kind: "analysis" | "figure"; title: string; status: "running" | "done" | "error";
  /** The saved result, once an analysis has run. */
  analysisId?: string;
  /** A figure's settings, once known. */
  spec?: ChartSpec; reason?: string;
  error?: string;
  /** What is being done while it runs, when there is more to say than its name, such as the number of studies being pooled. */
  progress?: string;
};
export type RunView = PanelView;

/**
 * Opens as soon as an analysis or a figure is asked for, so something is seen to happen: the progress first, then the result with its AI
 * chat, or the figure. Several runs from a plan are listed with their state. It can be enlarged to the whole screen or made small.
 */
export function RunPanel({ items, view, focus, onView, onFocus, onClose, onOpen, renderAnalysis, dataset, besidePanel }: {
  items: RunItem[]; view: RunView; focus: string | null;
  onView: (v: RunView) => void; onFocus: (id: string) => void; onClose: () => void;
  /** Opens the item where it lives: the result in Results and Reporting, or the figure in the Visualization Studio. */
  onOpen: (item: RunItem) => void;
  renderAnalysis: (analysisId: string) => ReactNode;
  dataset: Dataset | null;
  /** A side panel (Analyse or Prepare with AI) is open on a laptop, so this one sits to its left. */
  besidePanel: boolean;
}) {
  const cur = items.find((x) => x.id === focus) ?? items[items.length - 1];
  if (!cur) return null;
  const running = items.filter((x) => x.status === "running").length;
  const where = cur.kind === "analysis" ? "Open in Results and Reporting" : "Open in Visualization Studio";

  return (
    <FloatingPanel label="Results panel" title={cur.title} view={view} onView={onView} onClose={onClose} besidePanel={besidePanel}
      minIcon={running ? <Loader2 className="h-4 w-4 flex-none animate-spin text-primary" aria-hidden="true" /> : <Check className="h-4 w-4 flex-none text-success-ink" aria-hidden="true" />}
      minText={running ? `Running ${running === 1 ? items.find((x) => x.status === "running")!.title : `${running} analyses`}` : `${items.length === 1 ? cur.title : `${items.length} results`} ready`}
      actions={cur.status === "done" && <button type="button" onClick={() => onOpen(cur)} className="hidden items-center gap-1 rounded-control px-2 py-1 text-sm text-primary hover:bg-hover sm:inline-flex"><ExternalLink className="h-4 w-4" aria-hidden="true" />{where}</button>}
      tabs={items.length > 1 && (
        <ul aria-label="Runs" className="flex gap-1 overflow-x-auto border-b border-line px-3 py-2">
          {items.map((x) => (
            <li key={x.id} className="flex-none">
              <button type="button" onClick={() => onFocus(x.id)} aria-current={x.id === cur.id ? "true" : undefined}
                className={`inline-flex max-w-56 items-center gap-1 rounded-full border px-2.5 py-1 text-xs ${x.id === cur.id ? "border-primary bg-surface-soft text-primary-hover" : "border-line text-ink-soft"}`}>
                <State item={x} /><span className="truncate">{x.title}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      footer={cur.status === "done" && <button type="button" onClick={() => onOpen(cur)} className="mt-3 inline-flex items-center gap-1 text-sm text-primary hover:underline sm:hidden"><ExternalLink className="h-4 w-4" aria-hidden="true" />{where}</button>}>
      {cur.status === "running" ? (
        <p className="flex items-center gap-2 py-8 text-sm text-ink-soft" role="status"><Loader2 className="h-5 w-5 flex-none animate-spin text-primary" aria-hidden="true" />{cur.kind === "analysis" ? (cur.progress ?? `Running ${cur.title}…`) : `Choosing a chart for "${cur.title}"…`}</p>
      ) : cur.status === "error" ? (
        <p role="alert" className="flex items-start gap-2 rounded-control border border-danger-line bg-danger-bg p-2 text-sm text-danger-ink"><AlertTriangle className="mt-0.5 h-4 w-4 flex-none" aria-hidden="true" />{cur.error}</p>
      ) : cur.kind === "analysis" && cur.analysisId ? (
        renderAnalysis(cur.analysisId)
      ) : cur.spec && dataset ? (
        <FigureView spec={cur.spec} reason={cur.reason} dataset={dataset} />
      ) : null}
    </FloatingPanel>
  );
}

function State({ item }: { item: RunItem }) {
  if (item.status === "running") return <Loader2 className="h-3.5 w-3.5 flex-none animate-spin" aria-label="Running" />;
  if (item.status === "error") return <AlertTriangle className="h-3.5 w-3.5 flex-none text-danger-ink" aria-label="Did not run" />;
  return item.kind === "figure" ? <BarChart3 className="h-3.5 w-3.5 flex-none" aria-label="Figure" /> : <Check className="h-3.5 w-3.5 flex-none text-success-ink" aria-label="Done" />;
}

function FigureView({ spec, reason, dataset }: { spec: ChartSpec; reason?: string; dataset: Dataset }) {
  const built = useMemo(() => { try { return { chart: buildChart(spec, dataset), error: null }; } catch (e) { return { chart: null, error: (e as Error).message }; } }, [spec, dataset]);
  return (
    <div className="space-y-2">
      {reason && <p className="text-sm text-ink-soft">{reason}</p>}
      {built.chart ? <div className="overflow-auto rounded-control border border-line bg-surface p-2"><Chart chart={built.chart} /></div> : <p role="alert" className="text-sm text-danger-ink">{built.error}</p>}
    </div>
  );
}
