"use client";

import { useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { OptionGroup } from "@/lib/protocol/options";
import { SUGGEST_FIELDS, type SuggestField } from "@/lib/protocol/suggest-fields";
import { SuggestButton, TextSuggestions, useSuggest } from "./ai-suggest";

const INPUT_CLASS =
  "w-full rounded-lg border border-line bg-white px-3 py-2 text-navy outline-none focus:border-navy/35 disabled:opacity-60";

/** Label row with an optional AI Suggest button, the control, and the suggestions under it. */
function FieldShell({
  label,
  htmlFor,
  value,
  onChange,
  suggest,
  disabled,
  aiAction,
  children,
}: {
  label: string;
  htmlFor: string;
  value: string;
  onChange: (v: string) => void;
  suggest?: SuggestField;
  disabled?: boolean;
  /** An AI button of the caller's own, shown at the end of the label row (in place of `suggest`). */
  aiAction?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 text-sm">
      {aiAction && !disabled ? (
        <>
          <div className="flex items-center justify-between gap-3">
            <label htmlFor={htmlFor} className="font-medium text-navy/85">
              {label}
            </label>
            {aiAction}
          </div>
          {children}
        </>
      ) : suggest && !disabled ? (
        <FieldWithSuggest label={label} htmlFor={htmlFor} value={value} onChange={onChange} suggest={suggest}>
          {children}
        </FieldWithSuggest>
      ) : (
        <>
          <label htmlFor={htmlFor} className="font-medium text-navy/85">
            {label}
          </label>
          {children}
        </>
      )}
    </div>
  );
}

function FieldWithSuggest({
  label,
  htmlFor,
  value,
  onChange,
  suggest,
  children,
}: {
  label: string;
  htmlFor: string;
  value: string;
  onChange: (v: string) => void;
  suggest: SuggestField;
  children: ReactNode;
}) {
  const s = useSuggest(suggest);
  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={htmlFor} className="font-medium text-navy/85">
          {label}
        </label>
        <SuggestButton onClick={s.run} pending={s.pending} again={!!s.result} label={SUGGEST_FIELDS[suggest].label} />
      </div>
      {children}
      {s.result && (
        <TextSuggestions
          result={s.result}
          hasValue={!!value.trim()}
          onClose={s.clear}
          onUse={(text, mode) => {
            onChange(mode === "append" && value.trim() ? `${value.trimEnd()}\n\n${text}` : text);
            s.clear();
          }}
        />
      )}
    </>
  );
}

export function TextField({
  label,
  value,
  onChange,
  disabled,
  type = "text",
  placeholder,
  options,
  suggest,
  aiAction,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  type?: string;
  placeholder?: string;
  /** Searchable suggestions; free text is still accepted. */
  options?: readonly OptionGroup[];
  suggest?: SuggestField;
  aiAction?: ReactNode;
}) {
  const id = useId();
  return (
    <FieldShell label={label} htmlFor={id} value={value} onChange={onChange} suggest={suggest} disabled={disabled} aiAction={aiAction}>
      {options ? (
        <ComboInput id={id} value={value} onChange={onChange} options={options} placeholder={placeholder} disabled={disabled} />
      ) : (
        <input
          id={id}
          type={type}
          value={value}
          placeholder={placeholder}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          className={INPUT_CLASS}
        />
      )}
    </FieldShell>
  );
}

export function TextAreaField({
  label,
  value,
  onChange,
  disabled,
  rows = 4,
  placeholder,
  suggest,
  aiAction,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  rows?: number;
  placeholder?: string;
  suggest?: SuggestField;
  aiAction?: ReactNode;
}) {
  const id = useId();
  const ref = useRef<HTMLTextAreaElement>(null);
  // Grow with the content so wrapped text is never clipped on narrow screens.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [value]);
  return (
    <FieldShell label={label} htmlFor={id} value={value} onChange={onChange} suggest={suggest} disabled={disabled} aiAction={aiAction}>
      <textarea
        id={id}
        ref={ref}
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        rows={rows}
        onChange={(e) => onChange(e.target.value)}
        className={`resize-y ${INPUT_CLASS}`}
      />
    </FieldShell>
  );
}

/**
 * A text input with a searchable, grouped list of suggestions under it. Typing filters the list; anything typed is kept as is,
 * so values that are not in the list ("Other") need no special handling.
 */
export function ComboInput({
  id,
  value,
  onChange,
  options,
  placeholder,
  disabled,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  options: readonly OptionGroup[];
  placeholder?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [filtering, setFiltering] = useState(false);
  // Enter picks an option only once the person has moved to one (arrow keys or mouse). Typing and pressing Enter keeps their text.
  const [navigated, setNavigated] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = `${id}-list`;

  const groups = useMemo(() => {
    const q = filtering ? value.trim().toLowerCase() : "";
    if (!q) return options;
    const words = q.split(/\s+/);
    return options
      .map((g) => ({ group: g.group, options: g.options.filter((o) => words.every((w) => o.toLowerCase().includes(w))) }))
      .filter((g) => g.options.length);
  }, [options, value, filtering]);
  const flat = groups.flatMap((g) => g.options);
  // Each option's position in the flat list, for keyboard highlighting across groups.
  const offsets = groups.map((_, gi) => groups.slice(0, gi).reduce((n, g) => n + g.options.length, 0));

  function choose(v: string) {
    onChange(v);
    setOpen(false);
    setFiltering(false);
  }

  function move(delta: number) {
    if (!flat.length) return;
    const next = (active + delta + flat.length) % flat.length;
    setActive(next);
    setNavigated(true);
    listRef.current?.querySelector(`[data-index="${next}"]`)?.scrollIntoView({ block: "nearest" });
  }

  return (
    <div className="relative">
      <input
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && navigated && flat.length ? `${listId}-${active}` : undefined}
        autoComplete="off"
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        // The list does not open on focus: an open list covers the fields below it, and a click meant for one of those fields
        // would pick an option instead. It opens on typing, the down arrow or the arrow button.
        onBlur={() => setOpen(false)}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setFiltering(true);
          setActive(0);
          setNavigated(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            if (!open) { setOpen(true); setFiltering(false); setActive(0); setNavigated(false); }
            else move(1);
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            move(-1);
          } else if (e.key === "Enter" && open && navigated && flat[active]) {
            e.preventDefault();
            choose(flat[active]);
          } else if (e.key === "Enter" && open) {
            setOpen(false);
          } else if (e.key === "Escape") {
            setOpen(false);
          }
        }}
        className={`pr-9 ${INPUT_CLASS}`}
      />
      <button
        type="button"
        tabIndex={-1}
        aria-label="Show options"
        disabled={disabled}
        onMouseDown={(e) => {
          e.preventDefault();
          (e.currentTarget.previousElementSibling as HTMLInputElement | null)?.focus();
          setFiltering(false);
          setNavigated(false);
          setOpen((o) => !o);
        }}
        className="absolute inset-y-0 right-0 flex w-9 items-center justify-center text-navy/55 hover:text-navy disabled:opacity-60"
      >
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
          <path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </button>
      {open && !disabled && (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-lg border border-line bg-white py-1 shadow-lg"
        >
          {groups.length === 0 && (
            <li className="px-3 py-2 text-navy/65">No match. Your text will be kept as typed.</li>
          )}
          {groups.map((g, gi) => (
            <li key={g.group} role="presentation">
              <p className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-navy/55">{g.group}</p>
              <ul role="group" aria-label={g.group}>
                {g.options.map((o, oi) => {
                  const i = offsets[gi] + oi;
                  return (
                    <li
                      key={o}
                      id={`${listId}-${i}`}
                      data-index={i}
                      role="option"
                      aria-selected={o === value}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        choose(o);
                      }}
                      onMouseEnter={() => { setActive(i); setNavigated(true); }}
                      className={`cursor-pointer px-3 py-1.5 ${navigated && i === active ? "bg-navy/5" : ""} ${o === value ? "font-medium text-cobalt" : "text-navy"}`}
                    >
                      {o}
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function SelectField<T extends string>({
  label,
  value,
  onChange,
  options,
  disabled,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: readonly T[];
  disabled?: boolean;
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5 text-sm">
      <span className="font-medium text-navy/85">{label}</span>
      <select
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value as T)}
        className="w-full min-w-0 rounded-lg border border-line bg-white px-3 py-2 text-navy outline-none focus:border-navy/35 disabled:opacity-60"
      >
        {options.map((o) => (
          <option key={o} value={o} className="capitalize">
            {o.replaceAll("_", " ")}
          </option>
        ))}
      </select>
    </label>
  );
}

export function SaveBar({
  onSave,
  pending,
  savedAt,
  error,
  disabled,
  dirty = false,
  auto = false,
}: {
  onSave: () => void;
  pending: boolean;
  savedAt: number | null;
  error: string | null;
  disabled?: boolean;
  dirty?: boolean;
  /** True when this section saves itself after you stop typing. */
  auto?: boolean;
}) {
  if (disabled) return null;

  let status: { text: string; className: string };
  if (pending) status = { text: "Saving...", className: "text-navy/65" };
  else if (error) status = { text: `Could not save: ${error}`, className: "text-red-600" };
  else if (dirty) {
    status = {
      text: auto ? "Unsaved changes. Saving shortly..." : "Unsaved changes. Select Save section to keep them.",
      className: "text-amber-700",
    };
  } else if (savedAt) {
    status = {
      text: `All changes saved at ${new Date(savedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`,
      className: "text-teal-ink",
    };
  } else {
    status = { text: auto ? "Changes save automatically." : "Not saved yet.", className: "text-navy/65" };
  }

  return (
    <div className="flex flex-wrap items-center gap-3 pt-2">
      <button
        type="button"
        onClick={onSave}
        disabled={pending}
        className="rounded-lg bg-cobalt px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-cobalt-dark disabled:opacity-50"
      >
        {pending ? "Saving..." : error ? "Retry" : auto ? "Save now" : "Save section"}
      </button>
      <span role="status" aria-live="polite" className={`text-sm ${status.className}`}>
        {status.text}
      </span>
    </div>
  );
}
