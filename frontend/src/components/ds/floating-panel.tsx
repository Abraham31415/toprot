"use client";

import type { ReactNode } from "react";
import { ChevronUp, Maximize2, Minimize2, Minus, X } from "lucide-react";

/** side: beside the work (a sheet from the bottom on a phone); full: the whole screen; min: a small bar. */
export type PanelView = "side" | "full" | "min";

/**
 * The frame of a panel that opens over the work without leaving the page: the results panel in Data Studio, and an enlarged figure.
 * It can be enlarged to the whole screen, made small to a bar, or closed.
 */
export function FloatingPanel({ label, title, view, onView, onClose, minText, minIcon, actions, tabs, footer, besidePanel = false, layer = "z-[60]", children }: {
  /** What the panel is, for screen readers, and the name of the small bar's button ("Show …"). */
  label: string;
  /** The line at the top: what is shown now. Plain text, because what is inside carries its own heading. */
  title: string;
  view: PanelView; onView: (v: PanelView) => void; onClose: () => void;
  /** What the small bar says, and its icon. */
  minText: string; minIcon: ReactNode;
  /** Buttons at the top beside the title, on a laptop. */
  actions?: ReactNode;
  /** A row under the top line, such as the list of runs. */
  tabs?: ReactNode;
  /** Under the content, on a phone, where the top line has no room for actions. */
  footer?: ReactNode;
  /** A side panel is open on a laptop, so this one sits to its left. */
  besidePanel?: boolean;
  /** Stacking: an enlarged figure opens above the results panel. */
  layer?: string;
  children: ReactNode;
}) {
  const full = view === "full";
  if (view === "min") {
    return (
      <button type="button" onClick={() => onView("side")} aria-label={`Show ${label.toLowerCase()}`}
        className={`fixed bottom-4 right-4 ${layer} flex max-w-[calc(100vw-2rem)] items-center gap-2 rounded-full border border-line bg-surface px-4 py-2 text-sm text-ink shadow-raised ${besidePanel ? "lg:right-[420px]" : ""}`}>
        {minIcon}
        <span className="truncate">{minText}</span>
        <ChevronUp className="h-4 w-4 flex-none text-ink-soft" aria-hidden="true" />
      </button>
    );
  }

  return (
    <section aria-label={label} role="dialog" aria-modal={full}
      className={`fixed ${layer} flex flex-col border border-line bg-surface shadow-raised ${full
        ? "inset-0 sm:inset-4 sm:rounded-card"
        : `inset-x-0 bottom-0 h-[75dvh] rounded-t-card sm:inset-x-auto sm:bottom-4 sm:right-4 sm:h-[min(80dvh,760px)] sm:w-[min(560px,calc(100vw-2rem))] sm:rounded-card ${besidePanel ? "lg:right-[420px]" : ""}`}`}>
      <div className="flex items-center gap-1 border-b border-line px-3 py-2">
        <p className="type-card min-w-0 flex-1 truncate">{title}</p>
        {actions}
        <button type="button" onClick={() => onView("min")} aria-label="Minimise" title="Minimise" className="rounded-control p-2 text-ink-soft hover:bg-hover"><Minus className="h-4 w-4" aria-hidden="true" /></button>
        <button type="button" onClick={() => onView(full ? "side" : "full")} aria-label={full ? "Make smaller" : "Enlarge"} title={full ? "Make smaller" : "Enlarge"} className="rounded-control p-2 text-ink-soft hover:bg-hover">{full ? <Minimize2 className="h-4 w-4" aria-hidden="true" /> : <Maximize2 className="h-4 w-4" aria-hidden="true" />}</button>
        <button type="button" onClick={onClose} aria-label={`Close ${label.toLowerCase()}`} title="Close" className="rounded-control p-2 text-ink-soft hover:bg-hover"><X className="h-4 w-4" aria-hidden="true" /></button>
      </div>
      {tabs}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
        {children}
        {footer}
      </div>
    </section>
  );
}
