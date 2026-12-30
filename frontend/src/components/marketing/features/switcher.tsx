"use client";

import { useId, useState, type KeyboardEvent, type ReactNode } from "react";

// Shows one of several visuals at a time. The visuals are drawn on the server and only shown or hidden here, so neither the study nor
// the code that worked it out is sent to the browser.

export type Pane = { id: string; label: ReactNode; pane: ReactNode };

/** `dark` is for a switch on the navy band. */
export function Switcher({ label, panes, dark = false, className = "" }: { label: string; panes: Pane[]; dark?: boolean; className?: string }) {
  const [current, setCurrent] = useState(0);
  const base = useId();
  const look = dark
    ? { on: "border-white bg-white text-navy", off: "border-white/30 text-white/85 hover:border-white hover:text-white" }
    : { on: "border-navy bg-navy text-white", off: "border-line-strong bg-surface text-ink-soft hover:border-navy hover:text-ink" };
  const onKey = (e: KeyboardEvent, i: number) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (i + step + panes.length) % panes.length;
    setCurrent(next);
    document.getElementById(`${base}-tab-${next}`)?.focus();
  };
  return (
    <div className={`min-w-0 ${className}`}>
      <div role="tablist" aria-label={label} className="flex flex-wrap gap-1.5">
        {panes.map((p, i) => {
          const on = i === current;
          return (
            <button
              key={p.id} id={`${base}-tab-${i}`} type="button" role="tab" aria-selected={on} aria-controls={`${base}-panel-${i}`} tabIndex={on ? 0 : -1}
              onClick={() => setCurrent(i)} onKeyDown={(e) => onKey(e, i)}
              className={`inline-flex min-h-10 items-center gap-2 rounded-full border px-3.5 text-sm font-medium transition-colors ${on ? look.on : look.off}`}
            >
              {p.label}
            </button>
          );
        })}
      </div>
      {panes.map((p, i) => (
        <div key={p.id} id={`${base}-panel-${i}`} role="tabpanel" aria-labelledby={`${base}-tab-${i}`} hidden={i !== current} className="mt-5 motion-safe:animate-[home-fade-in_.35s_ease-out]">{p.pane}</div>
      ))}
    </div>
  );
}
