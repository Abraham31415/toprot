"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import { MAX_OUTLINE_POINTS, MAX_POINT_CHARS, type IdeaRole, type SectionIdea } from "@/lib/writing/ai";

// The outline a section is drafted from: ideas proposed from the project's material, plus the author's own points. The author ticks the
// ones to keep, edits their wording and puts them in order. Only ticked points are sent to the draft, in this order.

export type OutlinePoint = { id: string; text: string; on: boolean; role?: IdeaRole; idea?: SectionIdea };

const ROLE_LABEL: Record<IdeaRole, string> = {
  context: "Context", evidence: "Evidence", disagreement: "Sources disagree", gap: "Gap", aim: "Aim", method: "Method",
  finding: "Finding", comparison: "Comparison", limitation: "Limitation", implication: "Implication",
};

let seq = 0;
export const newPointId = () => `p${Date.now().toString(36)}${(seq++).toString(36)}`;

/** Outline points from verified ideas. A flagged idea starts unticked, so it is only drafted if the author chooses it. */
export function pointsFromIdeas(ideas: SectionIdea[]): OutlinePoint[] {
  return ideas.map((idea) => ({ id: newPointId(), text: idea.text, on: !idea.flags.length, role: idea.role, idea }));
}

const iconBtn = "rounded p-0.5 text-navy/55 hover:bg-soft hover:text-cobalt disabled:opacity-30 disabled:hover:bg-transparent";

export function OutlineEditor({ points, onChange, missing, readOnly = false }: {
  points: OutlinePoint[]; onChange: (p: OutlinePoint[]) => void; missing: string[]; readOnly?: boolean;
}) {
  const [own, setOwn] = useState("");
  const full = points.length >= MAX_OUTLINE_POINTS;
  const set = (id: string, patch: Partial<OutlinePoint>) => onChange(points.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  const move = (i: number, by: -1 | 1) => {
    const j = i + by;
    if (j < 0 || j >= points.length) return;
    const next = [...points];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  const add = (text: string) => {
    const t = text.replace(/\s+/g, " ").trim().slice(0, MAX_POINT_CHARS);
    if (!t || full) return;
    onChange([...points, { id: newPointId(), text: t, on: true }]);
  };

  return (
    <div className="space-y-2">
      <ol className="space-y-1.5" aria-label="Outline">
        {points.map((p, i) => {
          const idea = p.idea;
          const quotes = (idea?.evidence ?? []).filter((e) => e.quote);
          return (
            <li key={p.id} className={`rounded-md border p-2 ${p.on ? "border-line bg-white" : "border-dashed border-line bg-paper/60"}`}>
              <div className="flex items-start gap-1.5">
                <input type="checkbox" checked={p.on} disabled={readOnly} onChange={(e) => set(p.id, { on: e.target.checked })} aria-label={`Use point ${i + 1} in the draft`} className="mt-1" />
                <span className="mt-0.5 w-4 shrink-0 text-right text-xs text-navy/45">{i + 1}.</span>
                <div className="min-w-0 flex-1">
                  {(p.role || !idea) && (
                    <span className={`mb-0.5 inline-block rounded px-1.5 text-[10px] font-medium uppercase tracking-wide ${idea ? "bg-soft text-cobalt" : "bg-paper text-navy/60"}`}>
                      {p.role ? ROLE_LABEL[p.role] : "Your point"}
                    </span>
                  )}
                  <textarea
                    value={p.text} rows={Math.min(4, Math.max(1, Math.ceil(p.text.length / 48)))} maxLength={MAX_POINT_CHARS} readOnly={readOnly}
                    onChange={(e) => set(p.id, { text: e.target.value })} aria-label={`Point ${i + 1}`}
                    className={`block w-full resize-none rounded border border-transparent bg-transparent px-1 py-0.5 text-xs leading-snug hover:border-line focus:border-cobalt focus:outline-none ${p.on ? "text-navy" : "text-navy/50"}`}
                  />
                  {idea && (idea.flags.length > 0 ? (
                    <p className="mt-0.5 px-1 text-[11px] text-amber-800">{idea.flags.join(" ")}</p>
                  ) : idea.sourceLabels.length > 0 ? (
                    <details className="px-1 text-[11px] text-navy/60">
                      <summary className="cursor-pointer hover:text-cobalt">From {idea.sourceLabels.length === 1 ? idea.sourceLabels[0] : `${idea.sourceLabels.length} sources`}</summary>
                      <ul className="mt-0.5 space-y-0.5">
                        {idea.sourceLabels.map((l, k) => <li key={k}>{l}</li>)}
                        {quotes.map((e, k) => <li key={`q${k}`} className="italic">&ldquo;{e.quote}&rdquo;</li>)}
                      </ul>
                    </details>
                  ) : null)}
                  {!idea && <p className="px-1 text-[11px] text-navy/50">The draft covers this only if your material supports it; otherwise it is listed as not covered.</p>}
                </div>
                {!readOnly && (
                  <div className="flex shrink-0 flex-col">
                    <button type="button" onClick={() => move(i, -1)} disabled={i === 0} className={iconBtn} aria-label={`Move point ${i + 1} up`}><ArrowUp className="h-3.5 w-3.5" /></button>
                    <button type="button" onClick={() => move(i, 1)} disabled={i === points.length - 1} className={iconBtn} aria-label={`Move point ${i + 1} down`}><ArrowDown className="h-3.5 w-3.5" /></button>
                    <button type="button" onClick={() => onChange(points.filter((x) => x.id !== p.id))} className={iconBtn} aria-label={`Remove point ${i + 1}`}><X className="h-3.5 w-3.5" /></button>
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      {!readOnly && (
        <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); add(own); setOwn(""); }}>
          <label htmlFor="outline-own" className="sr-only">Add your own point</label>
          <input id="outline-own" value={own} maxLength={MAX_POINT_CHARS} onChange={(e) => setOwn(e.target.value)} disabled={full}
            placeholder={full ? `Up to ${MAX_OUTLINE_POINTS} points` : "Add your own point"} className="min-w-0 flex-1 rounded border border-navy/25 px-2 py-1 text-xs" />
          <button type="submit" disabled={!own.trim() || full} className="inline-flex items-center gap-1 rounded-md border border-navy/25 px-2 py-1 text-xs text-navy hover:border-cobalt disabled:opacity-50"><Plus className="h-3.5 w-3.5" aria-hidden="true" />Add</button>
        </form>
      )}

      {missing.length > 0 && (
        <div className="rounded bg-paper px-2 py-1.5 text-xs text-navy/75">
          <p className="font-medium text-navy">Your material does not cover</p>
          <ul className="mt-0.5 space-y-1">
            {missing.map((m, i) => {
              const added = points.some((p) => p.text === m);
              return (
                <li key={i} className="flex items-start gap-1.5">
                  <span className="flex-1">{m}</span>
                  {!readOnly && <button type="button" disabled={added || full} onClick={() => add(m)} className="shrink-0 text-cobalt underline disabled:text-navy/40 disabled:no-underline">{added ? "Added" : "Add as a point"}</button>}
                </li>
              );
            })}
          </ul>
          <p className="mt-1 text-navy/55">Save a source for these first (Find support helps), or write them yourself.</p>
        </div>
      )}
    </div>
  );
}
