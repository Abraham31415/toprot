"use client";

import { useState, useTransition } from "react";
import { suggestProtocolField } from "@/lib/protocol/suggest";
import type { SuggestField, SuggestResult } from "@/lib/protocol/suggest-fields";
import { useProtocolLive } from "../protocol-context";

/** Asks the AI for suggestions for one field, using everything typed so far in the protocol as context. */
export function useSuggest(field: SuggestField) {
  const { snapshot } = useProtocolLive();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<SuggestResult | null>(null);
  const [runId, setRunId] = useState(0);
  return {
    pending,
    result,
    /** Changes with every new reply; use it as a React key so a tick-list resets. */
    runId,
    run: () =>
      start(async () => {
        const r = await suggestProtocolField(field, snapshot, crypto.randomUUID());
        setResult(r);
        setRunId((n) => n + 1);
      }),
    clear: () => setResult(null),
  };
}

export function SuggestButton({
  onClick,
  pending,
  again,
  label,
}: {
  onClick: () => void;
  pending: boolean;
  again?: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={pending}
      aria-label={`Suggest ${label} with AI`}
      className="group inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-purple-700 transition-colors hover:bg-purple-50 disabled:cursor-wait disabled:opacity-70"
    >
      <svg
        width="14"
        height="14"
        viewBox="0 0 16 16"
        aria-hidden
        className={`shrink-0 ${pending ? "animate-pulse" : "transition-transform group-hover:scale-110"}`}
      >
        <path
          d="M6.5 1.5l1.2 3.3a2 2 0 0 0 1.2 1.2l3.3 1.2-3.3 1.2a2 2 0 0 0-1.2 1.2L6.5 12.9 5.3 9.6a2 2 0 0 0-1.2-1.2L.8 7.2l3.3-1.2a2 2 0 0 0 1.2-1.2z"
          fill="currentColor"
        />
        <path d="M12.8 10.2l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6z" fill="currentColor" opacity="0.6" />
      </svg>
      {pending ? "Drafting..." : again ? "Suggest again" : "Suggest"}
    </button>
  );
}

function Panel({ children, onClose, error }: { children?: React.ReactNode; onClose: () => void; error?: string }) {
  return (
    <div className="mt-2 rounded-lg border border-purple-200 bg-purple-50/50 p-3 text-sm" role="region" aria-label="AI suggestions">
      <div className="mb-2 flex items-center justify-between gap-3">
        <p className="text-xs font-medium text-purple-800">
          {error ? "No suggestions" : "AI suggestions. Check them and edit to fit your study."}
        </p>
        <button type="button" onClick={onClose} className="text-xs text-navy/65 hover:text-navy">
          Dismiss
        </button>
      </div>
      {error ? <p className="text-red-600">{error}</p> : children}
    </div>
  );
}

/** Alternatives for a single text field: each can replace the current text or be added after it. */
export function TextSuggestions({
  result,
  hasValue,
  onUse,
  onClose,
}: {
  result: SuggestResult;
  hasValue: boolean;
  onUse: (text: string, mode: "replace" | "append") => void;
  onClose: () => void;
}) {
  if (result.error || result.kind !== "text") return <Panel onClose={onClose} error={result.error ?? "Unexpected reply."} />;
  return (
    <Panel onClose={onClose}>
      <ul className="flex flex-col gap-2">
        {result.options.map((o, i) => (
          <li key={i} className="rounded-md border border-line bg-white p-2.5">
            <p className="whitespace-pre-wrap text-navy">{o}</p>
            <div className="mt-2 flex gap-3">
              <button type="button" onClick={() => onUse(o, "replace")} className="text-xs font-medium text-cobalt hover:underline">
                {hasValue ? "Replace mine" : "Use this"}
              </button>
              {hasValue && (
                <button type="button" onClick={() => onUse(o, "append")} className="text-xs font-medium text-cobalt hover:underline">
                  Add after mine
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/** A tick-list of suggested items (criteria, objectives, variables); the ticked ones are added. */
export function PickSuggestions({
  result,
  items,
  onAdd,
  onClose,
}: {
  result: SuggestResult;
  items: { label: string; detail?: string }[];
  onAdd: (indexes: number[]) => void;
  onClose: () => void;
}) {
  const [picked, setPicked] = useState<Set<number>>(() => new Set(items.map((_, i) => i)));
  if (result.error) return <Panel onClose={onClose} error={result.error} />;
  return (
    <Panel onClose={onClose}>
      <ul className="flex flex-col gap-1.5">
        {items.map((it, i) => (
          <li key={i}>
            <label className="flex cursor-pointer items-start gap-2 rounded-md bg-white px-2.5 py-2">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={picked.has(i)}
                onChange={(e) =>
                  setPicked((prev) => {
                    const next = new Set(prev);
                    if (e.target.checked) next.add(i);
                    else next.delete(i);
                    return next;
                  })
                }
              />
              <span className="min-w-0">
                {it.detail && <span className="mr-1.5 text-xs font-medium uppercase tracking-wide text-purple-700">{it.detail}</span>}
                <span className="text-navy">{it.label}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <button
        type="button"
        disabled={picked.size === 0}
        onClick={() => onAdd([...picked].sort((a, b) => a - b))}
        className="mt-3 rounded-lg bg-cobalt px-3 py-1.5 text-xs font-medium text-white hover:bg-cobalt-dark disabled:opacity-50"
      >
        Add {picked.size} selected
      </button>
    </Panel>
  );
}
