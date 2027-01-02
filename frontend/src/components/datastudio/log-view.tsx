"use client";

import { Lightbulb, ScrollText, X } from "lucide-react";
import type { LogEntry, Suggestion } from "@/lib/datastudio/log";

const FROM: Record<Suggestion["from_step"], string> = { results: "the results chat", analyse: "Analyse with AI", prepare: "Prepare with AI" };

/**
 * Suggestions another step made for this one. Open only fills the form (or the request box); the person still checks it and presses
 * Run or Prepare themselves. Dismiss hides it and is recorded in the log, so the AI steps do not suggest it again.
 */
export function SuggestionList({ items, onOpen, onDismiss, openLabel = "Open" }: { items: Suggestion[]; onOpen: (s: Suggestion) => void; onDismiss: (s: Suggestion) => void; openLabel?: string }) {
  if (!items.length) return null;
  return (
    <section aria-label="Suggestions" className="space-y-1">
      {items.map((s) => (
        <div key={s.id} className="flex items-start gap-2 rounded-control border border-info-line bg-info-bg px-3 py-2 text-sm text-info-ink">
          <Lightbulb className="mt-0.5 h-4 w-4 flex-none" aria-hidden="true" />
          <p className="min-w-0 flex-1"><span className="font-medium">Suggested by {FROM[s.from_step]}:</span> {s.title}.{s.why ? ` ${s.why}` : ""}</p>
          <button type="button" onClick={() => onOpen(s)} className="flex-none font-medium underline">{openLabel}</button>
          <button type="button" onClick={() => onDismiss(s)} aria-label={`Dismiss the suggestion: ${s.title}`} className="flex-none"><X className="h-4 w-4" aria-hidden="true" /></button>
        </div>
      ))}
    </section>
  );
}

const WHERE = { step: "Data", analysis: "Analysis", suggestion: "Suggestion" } as const;
const STATUS = { open: "waiting", opened: "opened", dismissed: "dismissed" } as const;

/** The dataset's analysis log, newest first, folded away until opened. */
export function LogView({ entries }: { entries: LogEntry[] | null }) {
  if (!entries?.length) return null;
  const newest = [...entries].reverse();
  return (
    <details className="rounded-control border border-line p-3 text-sm">
      <summary className="flex cursor-pointer items-center gap-2 font-medium text-ink"><ScrollText className="h-4 w-4" aria-hidden="true" />Analysis log ({entries.length})</summary>
      <p className="type-caption mt-1">What was done to this dataset and why. The AI steps read it, so each knows what the others did.</p>
      <ol className="mt-2 space-y-2">
        {newest.map((e, i) => (
          <li key={`${e.kind}-${i}`} className="border-l-2 border-line pl-2">
            <p className="text-ink"><span className="type-eyebrow mr-1">{WHERE[e.kind]}{e.kind !== "suggestion" ? ` · v${e.version}` : ` · ${STATUS[e.status]}`}</span>{e.text}</p>
            {e.why && <p className="type-caption">Why: {e.why}</p>}
          </li>
        ))}
      </ol>
    </details>
  );
}
