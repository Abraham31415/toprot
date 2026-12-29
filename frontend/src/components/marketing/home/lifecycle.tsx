"use client";

import { useId, useState } from "react";
import { ArrowRight, Check, type LucideIcon } from "lucide-react";
import { STAGES } from "./content";
import { ScreenClip, type ClipSource } from "./clip";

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
        <span aria-hidden="true" className="absolute left-[10%] top-5 hidden h-0.5 -translate-y-px bg-primary transition-[width] duration-500 sm:block" style={{ width: `${(current / (stages.length - 1)) * 80}%` }} />
        {stages.map((s, i) => {
          const on = i === current;
          const done = i < current;
          return (
            <button
              key={s.n} id={`${base}-tab-${i}`} type="button" role="tab" aria-selected={on} aria-controls={`${base}-panel`} tabIndex={on ? 0 : -1}
              onClick={() => go(i)} onKeyDown={(e) => onKey(e, i)}
              className={`group relative flex flex-none items-center gap-1.5 rounded-full border py-1 pl-1 pr-3 text-xs font-medium transition-colors sm:flex-col sm:gap-2.5 sm:rounded-none sm:border-0 sm:px-2 sm:py-0 sm:text-sm ${on ? "border-primary bg-surface text-ink sm:bg-transparent" : "border-line text-ink-soft hover:text-ink"}`}
            >
              <span className={`relative flex h-6 w-6 flex-none items-center justify-center rounded-full text-xs font-semibold tabular-nums transition-all sm:h-10 sm:w-10 sm:text-sm ${on ? "bg-primary text-white shadow-raised sm:scale-110" : done ? "bg-navy text-white" : "border border-line-strong bg-surface text-ink-soft group-hover:border-primary"}`}>
                {done ? <Check className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" /> : s.n}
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
            <div className="mt-6 border-t border-line pt-4">
              <p className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-ink-muted">
                <span aria-hidden="true" className="flex items-center text-primary"><span className="h-px w-5 bg-primary" /><ArrowRight className="-ml-1 h-3.5 w-3.5" /></span>
                Carries into {next.title}
              </p>
              <p className="type-body mt-1.5 first-letter:uppercase">{st.passes}</p>
              <button type="button" onClick={() => go(current + 1, true)} className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">
                Next: {next.title}<ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
        <ScreenClip key={`clip-${st.n}`} clip={st.clip} className="motion-safe:animate-[home-fade-in_.35s_ease-out]" />
      </div>
    </div>
  );
}
