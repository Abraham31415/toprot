"use client";

import { useState, useTransition } from "react";
import { setFormRound } from "./form-actions";

/** A form's round label (Baseline, 6-month follow-up), shown under its title and editable in place by editors. */
export function RoundLabel({ studyId, formId, label, canWrite }: { studyId: string; formId: string; label: string | null; canWrite: boolean }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(label ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!editing) {
    if (!label && !canWrite) return null;
    return (
      <span className="block text-xs text-navy/60">
        {label ? `Round: ${label}` : null}
        {canWrite && <button type="button" onClick={() => setEditing(true)} className={`${label ? "ml-2 " : ""}text-cobalt underline`}>{label ? "Change" : "Set round"}</button>}
      </span>
    );
  }
  const save = () => start(async () => {
    const r = await setFormRound(studyId, formId, value);
    if (r.error) { setError(r.error); return; }
    setError(null); setEditing(false);
  });
  return (
    <span className="mt-1 flex flex-wrap items-center gap-2">
      <input value={value} onChange={(e) => setValue(e.target.value)} maxLength={60} placeholder="For example: Baseline" aria-label="Round label"
        className="min-w-0 flex-1 rounded-md border border-navy/25 px-2 py-1 text-xs text-navy" />
      <button type="button" disabled={pending} onClick={save} className="rounded-md border border-navy/25 px-2 py-1 text-xs font-medium text-navy disabled:opacity-50">Save</button>
      <button type="button" onClick={() => { setEditing(false); setValue(label ?? ""); setError(null); }} className="text-xs text-navy/60 underline">Cancel</button>
      {error && <span role="alert" className="basis-full text-xs text-red-600">{error}</span>}
    </span>
  );
}
