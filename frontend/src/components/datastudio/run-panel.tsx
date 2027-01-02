"use client";

import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { AlertTriangle, BarChart3, Check, ChevronUp, ExternalLink, Loader2, Maximize2, Minimize2, Minus, PanelRightClose, X } from "lucide-react";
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
};
/** side: beside the work (a sheet from the bottom on a phone); full: the whole screen; min: a small bar. */
export type RunView = "side" | "full" | "min";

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
  const { ref: panelRef, ...place } = usePlace();
  const cur = items.find((x) => x.id === focus) ?? items[items.length - 1];
  if (!cur) return null;
  const running = items.filter((x) => x.status === "running").length;
  const where = cur.kind === "analysis" ? "Open in Results and Reporting" : "Open in Visualization Studio";

  if (view === "min") {
    return (
      <button type="button" onClick={() => onView("side")} aria-label="Show results panel"
        className={`fixed bottom-4 right-4 z-[60] flex max-w-[calc(100vw-2rem)] items-center gap-2 rounded-full border border-line bg-surface px-4 py-2 text-sm text-ink shadow-raised ${besidePanel ? "lg:right-[420px]" : ""}`}>
        {running ? <Loader2 className="h-4 w-4 flex-none animate-spin text-primary" aria-hidden="true" /> : <Check className="h-4 w-4 flex-none text-success-ink" aria-hidden="true" />}
        <span className="truncate">{running ? `Running ${running === 1 ? items.find((x) => x.status === "running")!.title : `${running} analyses`}` : `${items.length === 1 ? cur.title : `${items.length} results`} ready`}</span>
        <ChevronUp className="h-4 w-4 flex-none text-ink-soft" aria-hidden="true" />
      </button>
    );
  }

  const full = view === "full";
  // Moved or resized by the person (laptop), or the sheet's height (phone); otherwise the default place.
  const moved = !full && place.wide && place.rect;
  const style = full ? undefined : moved ? { left: place.rect!.x, top: place.rect!.y, width: place.rect!.w, height: place.rect!.h } : !place.wide && place.sheet ? { height: `${place.sheet}dvh` } : undefined;
  return (
    <section ref={panelRef} aria-label="Results panel" role="dialog" aria-modal={full} style={style}
      className={`fixed z-[60] flex flex-col border border-line bg-surface shadow-raised ${full
        ? "inset-0 sm:inset-4 sm:rounded-card"
        : moved ? "rounded-card"
        : `inset-x-0 bottom-0 h-[75dvh] rounded-t-card sm:inset-x-auto sm:bottom-4 sm:right-4 sm:h-[min(80dvh,760px)] sm:w-[min(560px,calc(100vw-2rem))] sm:rounded-card ${besidePanel ? "lg:right-[420px]" : ""}`}`}>
      {!full && !place.wide && (
        <div onPointerDown={place.startSheet} className="flex cursor-ns-resize touch-none justify-center pt-2" aria-hidden="true"><span className="h-1.5 w-10 rounded-full bg-line-strong" /></div>
      )}
      {!full && place.wide && <Edges onStart={place.startResize} />}
      <div onPointerDown={full ? undefined : place.startDrag} className={`flex items-center gap-1 border-b border-line px-3 py-2 ${!full && place.wide ? "cursor-move select-none" : ""}`} title={!full && place.wide ? "Drag to move" : undefined}>
        {/* Not a heading: the result or figure below carries its own, so its title is not announced twice. */}
        <p className="type-card min-w-0 flex-1 truncate">{cur.title}</p>
        {cur.status === "done" && <button type="button" onClick={() => onOpen(cur)} className="hidden items-center gap-1 rounded-control px-2 py-1 text-sm text-primary hover:bg-hover sm:inline-flex"><ExternalLink className="h-4 w-4" aria-hidden="true" />{where}</button>}
        {moved && <button type="button" onClick={place.reset} aria-label="Put back in place" title="Put back in place" className="rounded-control p-2 text-ink-soft hover:bg-hover"><PanelRightClose className="h-4 w-4" aria-hidden="true" /></button>}
        <button type="button" onClick={() => onView("min")} aria-label="Minimise" title="Minimise" className="rounded-control p-2 text-ink-soft hover:bg-hover"><Minus className="h-4 w-4" aria-hidden="true" /></button>
        <button type="button" onClick={() => onView(full ? "side" : "full")} aria-label={full ? "Make smaller" : "Enlarge"} title={full ? "Make smaller" : "Enlarge"} className="rounded-control p-2 text-ink-soft hover:bg-hover">{full ? <Minimize2 className="h-4 w-4" aria-hidden="true" /> : <Maximize2 className="h-4 w-4" aria-hidden="true" />}</button>
        <button type="button" onClick={onClose} aria-label="Close results panel" title="Close" className="rounded-control p-2 text-ink-soft hover:bg-hover"><X className="h-4 w-4" aria-hidden="true" /></button>
      </div>
      {items.length > 1 && (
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
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
        {cur.status === "running" ? (
          <p className="flex items-center gap-2 py-8 text-sm text-ink-soft" role="status"><Loader2 className="h-5 w-5 flex-none animate-spin text-primary" aria-hidden="true" />{cur.kind === "analysis" ? `Running ${cur.title}…` : `Choosing a chart for "${cur.title}"…`}</p>
        ) : cur.status === "error" ? (
          <p role="alert" className="flex items-start gap-2 rounded-control border border-danger-line bg-danger-bg p-2 text-sm text-danger-ink"><AlertTriangle className="mt-0.5 h-4 w-4 flex-none" aria-hidden="true" />{cur.error}</p>
        ) : cur.kind === "analysis" && cur.analysisId ? (
          renderAnalysis(cur.analysisId)
        ) : cur.spec && dataset ? (
          <FigureView spec={cur.spec} reason={cur.reason} dataset={dataset} />
        ) : null}
        {cur.status === "done" && <button type="button" onClick={() => onOpen(cur)} className="mt-3 inline-flex items-center gap-1 text-sm text-primary hover:underline sm:hidden"><ExternalLink className="h-4 w-4" aria-hidden="true" />{where}</button>}
      </div>
    </section>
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

// --- Moving and resizing ---------------------------------------------------------------------------------------------------------------

type Rect = { x: number; y: number; w: number; h: number };
type Side = "l" | "r" | "b" | "bl" | "br";
const KEY = "toprot:run-panel";
const MIN_W = 360, MIN_H = 260, GAP = 8;
const read = (): { rect: Rect | null; sheet: number | null } => {
  try { const v = JSON.parse(sessionStorage.getItem(KEY) ?? "null"); return { rect: v?.rect ?? null, sheet: typeof v?.sheet === "number" ? v.sheet : null }; } catch { return { rect: null, sheet: null }; }
};
/** Keeps a panel whole on the screen, at least its minimum size. */
export function clampRect(r: Rect, vw: number, vh: number): Rect {
  const w = Math.max(MIN_W, Math.min(r.w, vw - 2 * GAP)), h = Math.max(MIN_H, Math.min(r.h, vh - 2 * GAP));
  return { w, h, x: Math.max(GAP, Math.min(r.x, vw - w - GAP)), y: Math.max(GAP, Math.min(r.y, vh - h - GAP)) };
}

/**
 * Where the panel sits. On a laptop it can be dragged by its top bar and resized from its sides and bottom corners, and stays whole on
 * the screen; on a phone the sheet's height can be dragged. Remembered for the browser tab, and "Put back in place" forgets it.
 */
function usePlace() {
  const ref = useRef<HTMLElement>(null);
  const [wide, setWide] = useState(() => typeof window !== "undefined" && window.matchMedia("(min-width: 640px)").matches);
  const [rect, setRect] = useState<Rect | null>(() => (typeof window === "undefined" ? null : read().rect));
  const [sheet, setSheet] = useState<number | null>(() => (typeof window === "undefined" ? null : read().sheet));
  useEffect(() => { try { sessionStorage.setItem(KEY, JSON.stringify({ rect, sheet })); } catch { /* storage full or blocked: the place is only for this visit */ } }, [rect, sheet]);
  useEffect(() => {
    const m = window.matchMedia("(min-width: 640px)");
    const on = () => { setWide(m.matches); setRect((r) => (r ? clampRect(r, window.innerWidth, window.innerHeight) : r)); };
    m.addEventListener("change", on); window.addEventListener("resize", on);
    return () => { m.removeEventListener("change", on); window.removeEventListener("resize", on); };
  }, []);
  /** Follows the pointer until it is let go, starting from where the panel is now. */
  function follow(e: ReactPointerEvent, move: (start: Rect, dx: number, dy: number) => Rect) {
    const box = ref.current?.getBoundingClientRect();
    if (!box || e.button !== 0) return;
    e.preventDefault();
    const start = { x: box.left, y: box.top, w: box.width, h: box.height }, x0 = e.clientX, y0 = e.clientY;
    const onMove = (ev: PointerEvent) => setRect(clampRect(move(start, ev.clientX - x0, ev.clientY - y0), window.innerWidth, window.innerHeight));
    const onUp = () => { window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerup", onUp); };
    window.addEventListener("pointermove", onMove); window.addEventListener("pointerup", onUp);
  }
  const startDrag = (e: ReactPointerEvent) => {
    if ((e.target as HTMLElement).closest("button, a, input, select")) return;
    follow(e, (s, dx, dy) => ({ ...s, x: s.x + dx, y: s.y + dy }));
  };
  const startResize = (side: Side) => (e: ReactPointerEvent) => follow(e, (s, dx, dy) => {
    let { x, w, h } = s;
    if (side === "r" || side === "br") w = s.w + dx;
    if (side === "l" || side === "bl") { w = Math.max(MIN_W, s.w - dx); x = s.x + s.w - w; }
    if (side === "b" || side === "bl" || side === "br") h = s.h + dy;
    return { x, y: s.y, w, h };
  });
  const startSheet = (e: ReactPointerEvent) => {
    e.preventDefault();
    const onMove = (ev: PointerEvent) => setSheet(Math.round(Math.max(30, Math.min(95, (100 * (window.innerHeight - ev.clientY)) / window.innerHeight))));
    const onUp = () => { window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerup", onUp); };
    window.addEventListener("pointermove", onMove); window.addEventListener("pointerup", onUp);
  };
  return { ref, wide, rect, sheet, startDrag, startResize, startSheet, reset: () => setRect(null) };
}

/** Handles on the sides and bottom corners of the panel, for resizing with a mouse or a pen. */
function Edges({ onStart }: { onStart: (side: Side) => (e: ReactPointerEvent) => void }) {
  const h = "absolute z-10 touch-none";
  return (
    <>
      <div aria-hidden="true" onPointerDown={onStart("l")} className={`${h} -left-1 top-10 bottom-3 w-2 cursor-ew-resize`} />
      <div aria-hidden="true" onPointerDown={onStart("r")} className={`${h} -right-1 top-10 bottom-3 w-2 cursor-ew-resize`} />
      <div aria-hidden="true" onPointerDown={onStart("b")} className={`${h} -bottom-1 left-3 right-3 h-2 cursor-ns-resize`} />
      <div aria-hidden="true" onPointerDown={onStart("bl")} className={`${h} -bottom-1 -left-1 h-4 w-4 cursor-nesw-resize`} />
      <div aria-hidden="true" onPointerDown={onStart("br")} className={`${h} -bottom-1 -right-1 h-4 w-4 cursor-nwse-resize`} title="Drag to resize" />
    </>
  );
}
