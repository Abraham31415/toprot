"use client";

import { useId, useState } from "react";
import { ArrowRight, Check, CornerDownRight, type LucideIcon } from "lucide-react";
import { STAGES } from "./content";
import { LoopClip, type ClipSource } from "./clip";

// The five stages of a research project as an interactive stepper: pick a stage (tap, click or arrow keys) to see what you do there, a
// recording of it in the running app, and what it hands to the next stage. Each hand-off describes something the app does today.

export type Stage = { n: number; title: string; icon: LucideIcon; does: string; points: string[]; passes?: string; clip: ClipSource };

export function Lifecycle() {
  const stages = STAGES;
  const [current, setCurrent] = useState(0);
  const base = useId();
  const st = stages[current];
  const next = stages[current + 1];

  const go = (i: number, focus = false) => {
    setCurrent(i);
    if (focus) document.getElementById(`${base}-tab-${i}`)?.focus();
  };
  const onKey = (e: React.KeyboardEvent, i: number) => {
    const map: Record<string, number> = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: stages.length - 1 };
    if (!(e.key in map)) return;
    e.preventDefault();
    go((map[e.key] + stages.length) % stages.length, true);
  };

  return (
    <div className="min-w-0">
      <div role="tablist" aria-label="Stages of a research project" className="relative -mx-4 flex gap-2 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-5 sm:gap-0 sm:overflow-visible sm:px-0">
        <span aria-hidden="true" className="absolute left-[10%] right-[10%] top-5 hidden h-px bg-line-strong sm:block" />
        {stages.map((s, i) => {
          const on = i === current;
          const done = i < current;
          return (
            <button
              key={s.n} id={`${base}-tab-${i}`} type="button" role="tab" aria-selected={on} aria-controls={`${base}-panel`} tabIndex={on ? 0 : -1}
              onClick={() => go(i)} onKeyDown={(e) => onKey(e, i)}
              className={`group relative flex flex-none items-center gap-2 rounded-full border px-3 py-2 text-sm font-medium transition-colors sm:flex-col sm:gap-2.5 sm:rounded-none sm:border-0 sm:px-2 sm:py-0 ${on ? "border-primary bg-surface text-ink sm:bg-transparent" : "border-line text-ink-soft hover:text-ink"}`}
            >
              <span className={`relative flex h-8 w-8 flex-none items-center justify-center rounded-full text-sm font-semibold tabular-nums transition-all sm:h-10 sm:w-10 ${on ? "bg-primary text-white shadow-raised sm:scale-110" : done ? "bg-navy text-white" : "border border-line-strong bg-surface text-ink-soft group-hover:border-primary"}`}>
                {done ? <Check className="h-4 w-4" aria-hidden="true" /> : s.n}
              </span>
              <span className="whitespace-nowrap sm:whitespace-normal sm:text-center">{s.title}</span>
            </button>
          );
        })}
      </div>

      <div id={`${base}-panel`} role="tabpanel" aria-labelledby={`${base}-tab-${current}`} className="mt-8 grid grid-cols-1 items-center gap-8 lg:grid-cols-[minmax(0,4fr)_minmax(0,7fr)] lg:gap-12">
        <div key={st.n} className="min-w-0 motion-safe:animate-[home-fade-in_.35s_ease-out]">
          <p className="type-eyebrow flex items-center gap-2 !text-[0.75rem]"><st.icon className="h-4 w-4" aria-hidden="true" />Stage {st.n} of {stages.length}</p>
          <p className="type-lead mt-3 !text-ink">{st.does}</p>
          <ul className="mt-4 space-y-2.5">
            {st.points.map((p) => (
              <li key={p} className="type-body flex items-start gap-2.5"><Check className="mt-1 h-4 w-4 flex-none text-teal-ink" aria-hidden="true" /><span>{p}</span></li>
            ))}
          </ul>
          {st.passes && next && (
            <div className="mt-6 rounded-card border border-teal/30 bg-teal/5 p-4">
              <p className="flex items-start gap-2 text-sm font-medium text-teal-ink"><CornerDownRight className="mt-0.5 h-4 w-4 flex-none" aria-hidden="true" />Carries into {next.title}: {st.passes}</p>
              <button type="button" onClick={() => go(current + 1, true)} className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">
                Next: {next.title}<ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
        <figure key={`clip-${st.n}`} className="min-w-0 overflow-hidden rounded-frame border border-line bg-surface shadow-raised motion-safe:animate-[home-fade-in_.35s_ease-out]">
          <div className="flex items-center gap-2 border-b border-line bg-canvas px-3 py-2" aria-hidden="true">
            <span className="flex gap-1"><span className="h-2.5 w-2.5 rounded-full bg-line-strong" /><span className="h-2.5 w-2.5 rounded-full bg-line-strong" /><span className="h-2.5 w-2.5 rounded-full bg-line-strong" /></span>
            <span className="type-caption mx-auto truncate rounded-control bg-surface px-3 py-0.5">toprot.org</span>
          </div>
          <LoopClip clip={st.clip} />
        </figure>
      </div>
    </div>
  );
}
