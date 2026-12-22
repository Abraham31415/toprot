"use client";

import Link from "next/link";
import { ClipboardList, Play, RotateCcw } from "lucide-react";
import { Hint } from "@/components/ds/hint";
import type { ObjectiveOption } from "@/lib/protocol/objective-links";
import type { PlannedItem, PlannedState } from "@/lib/datastudio/planned";

const STATE: Record<PlannedState, { text: string; cls: string }> = {
  not_run: { text: "Not run", cls: "bg-surface-soft text-ink-soft" },
  done: { text: "Done", cls: "bg-success-bg text-success-ink" },
  out_of_date: { text: "Out of date", cls: "bg-warning-bg text-warning-ink" },
  not_in_dataset: { text: "Not in this dataset", cls: "bg-surface-soft text-ink-muted" },
  no_method: { text: "No Data Studio method", cls: "bg-surface-soft text-ink-muted" },
};

/**
 * The protocol's planned analyses, grouped by objective, with what each needs next. Run fills the analysis form with the planned
 * method, outcome and exposure; the result is linked to the objective when it is saved.
 */
export function PlannedList({ items, objectives, canRun, studyId, onRun, onOpen, onRerun }: {
  items: PlannedItem[]; objectives: ObjectiveOption[]; canRun: boolean; studyId: string;
  onRun: (item: PlannedItem) => void; onOpen: (item: PlannedItem) => void; onRerun: (item: PlannedItem) => void;
}) {
  if (!items.length) return null;
  const done = items.filter((i) => i.state === "done").length;
  const byObjective = new Map<string, PlannedItem[]>();
  for (const it of items) { const k = it.objectiveRef || ""; if (!byObjective.has(k)) byObjective.set(k, []); byObjective.get(k)!.push(it); }
  const heading = (ref: string) => { const o = objectives.find((x) => x.ref === ref); return o ? `${o.short}: ${o.description}` : ref ? "An objective no longer in the protocol" : "No objective"; };
  return (
    <details open={done < items.length} className="rounded-card border border-line bg-canvas p-3">
      <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-ink">
        <ClipboardList className="h-4 w-4 text-primary" aria-hidden="true" />Planned analyses
        <span className="type-caption font-normal">{done} of {items.length} done</span>
      </summary>
      <Hint className="mt-2">
        <p>These come from the planned analyses in the protocol. Run fills in the method, outcome and exposure, and links the result to its objective.</p>
        <p>A variable is found through its link to a dataset column, or a column with the same name. <Link href={`/studies/${studyId}/data/mapping`} className="underline">Link protocol variables</Link></p>
      </Hint>
      <div className="mt-2 space-y-3">
        {[...byObjective.entries()].map(([ref, list]) => (
          <section key={ref || "none"}>
            <h4 className="line-clamp-2 text-xs font-medium text-ink-soft">{heading(ref)}</h4>
            <ul className="mt-1 divide-y divide-line rounded-control border border-line bg-surface">
              {list.map((it) => (
                <li key={it.index} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="text-ink">{it.methodLabel}</p>
                    {(it.outcomeName || it.exposureName) && (
                      <p className="type-caption">{[it.outcomeName && `of ${it.outcomeName}`, it.exposureName && `by ${it.exposureName}`].filter(Boolean).join(" ")}</p>
                    )}
                  </div>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATE[it.state].cls}`}>{STATE[it.state].text}</span>
                  {it.state === "not_run" && canRun && (
                    <button type="button" onClick={() => onRun(it)} className="inline-flex items-center gap-1 rounded-control border border-line-strong px-2 py-1 text-xs font-medium text-primary hover:border-primary"><Play className="h-3.5 w-3.5" aria-hidden="true" />Run</button>
                  )}
                  {it.state === "out_of_date" && canRun && (
                    <button type="button" onClick={() => onRerun(it)} className="inline-flex items-center gap-1 rounded-control border border-line-strong px-2 py-1 text-xs font-medium text-primary hover:border-primary"><RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />Re-run</button>
                  )}
                  {(it.state === "done" || it.state === "out_of_date") && (
                    <button type="button" onClick={() => onOpen(it)} className="text-xs text-primary hover:underline">Open</button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </details>
  );
}
