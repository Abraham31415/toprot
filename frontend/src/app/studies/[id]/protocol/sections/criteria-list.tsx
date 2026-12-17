"use client";

import type { SuggestField } from "@/lib/protocol/suggest-fields";
import { PickSuggestions, SuggestButton, useSuggest } from "./ai-suggest";

export function CriteriaList({
  label,
  items,
  onChange,
  readOnly,
  suggest,
}: {
  label: string;
  items: string[];
  onChange: (items: string[]) => void;
  readOnly?: boolean;
  suggest?: SuggestField;
}) {
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      {suggest && !readOnly ? (
        <SuggestHeader label={label} field={suggest} items={items} onChange={onChange} />
      ) : (
        <span className="font-medium text-navy/85">{label}</span>
      )}
      <div className="flex flex-col gap-2">
        {items.map((item, i) => (
          <div key={i} className="flex gap-2">
            <input
              value={item}
              disabled={readOnly}
              aria-label={`${label} ${i + 1}`}
              onChange={(e) => {
                const next = [...items];
                next[i] = e.target.value;
                onChange(next);
              }}
              className="min-w-0 flex-1 rounded-lg border border-line bg-white px-3 py-2 text-navy outline-none focus:border-navy/35 disabled:opacity-60"
            />
            {!readOnly && (
              <button
                type="button"
                aria-label={`Remove ${label.toLowerCase()} ${i + 1}`}
                onClick={() => onChange(items.filter((_, idx) => idx !== i))}
                className="shrink-0 rounded-lg border border-line px-2.5 text-navy/65 hover:bg-navy/5"
              >
                ×
              </button>
            )}
          </div>
        ))}
        {!readOnly && (
          <button
            type="button"
            onClick={() => onChange([...items, ""])}
            className="self-start text-sm font-medium text-navy/75 hover:text-navy"
          >
            + Add criterion
          </button>
        )}
      </div>
    </div>
  );
}

function SuggestHeader({
  label,
  field,
  items,
  onChange,
}: {
  label: string;
  field: SuggestField;
  items: string[];
  onChange: (items: string[]) => void;
}) {
  const s = useSuggest(field);
  const suggested = s.result?.kind === "list" ? s.result.items : [];
  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <span className="font-medium text-navy/85">{label}</span>
        <SuggestButton onClick={s.run} pending={s.pending} again={!!s.result} label={label.toLowerCase()} />
      </div>
      {s.result && (
        <PickSuggestions
          key={s.runId}
          result={s.result}
          items={suggested.map((t) => ({ label: t }))}
          onClose={s.clear}
          onAdd={(idx) => {
            onChange([...items.filter((c) => c.trim()), ...idx.map((i) => suggested[i])]);
            s.clear();
          }}
        />
      )}
    </>
  );
}
