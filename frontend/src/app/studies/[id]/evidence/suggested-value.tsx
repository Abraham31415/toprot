"use client";

import { useState } from "react";
import { Sparkles } from "lucide-react";
import type { CellSuggestion } from "@/lib/evidence/fill";

const from = (s: CellSuggestion) => (s.source === "pdf" ? `PDF page ${s.page}` : "Abstract only");

function Quote({ s }: { s: CellSuggestion }) {
  return <blockquote className="mt-1.5 border-l-2 border-line pl-2 text-xs text-navy/75">&ldquo;{s.quote}&rdquo;</blockquote>;
}

/** A value waiting on an empty cell. Tapping it shows the words it was taken from. */
export function SuggestedValue({ s, name, onUse, onDismiss }: { s: CellSuggestion; name: string; onUse: () => void; onDismiss: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mb-1 rounded border border-dashed border-cobalt/60 bg-soft/40 p-1.5 max-md:text-sm md:text-xs">
      <button type="button" aria-expanded={open} aria-label={`Suggested ${name}: ${s.value}. ${open ? "Hide" : "Show"} its source`} onClick={() => setOpen((v) => !v)} className="block w-full text-left text-navy">
        <Sparkles className="mr-1 inline h-3 w-3 text-cobalt" aria-hidden="true" />{s.value}
        <span className="mt-0.5 block text-xs text-navy/60">{from(s)}</span>
      </button>
      {open && <Quote s={s} />}
      <div className="mt-1.5 flex gap-2">
        <button type="button" onClick={onUse} aria-label={`Use the suggested ${name}`} className="min-h-8 rounded-md border border-cobalt bg-white px-2.5 text-xs font-medium text-cobalt hover:bg-cobalt hover:text-white">Use</button>
        <button type="button" onClick={onDismiss} aria-label={`Dismiss the suggested ${name}`} className="min-h-8 px-1.5 text-xs text-navy/60 underline hover:text-navy">Dismiss</button>
      </div>
    </div>
  );
}

/** Where a value that was used came from. Gone once the researcher rewrites the value. */
export function UsedSource({ s }: { s: CellSuggestion }) {
  return (
    <details className="px-1 text-xs text-navy/60">
      <summary className="cursor-pointer hover:text-cobalt">{from(s)}</summary>
      <Quote s={s} />
    </details>
  );
}
