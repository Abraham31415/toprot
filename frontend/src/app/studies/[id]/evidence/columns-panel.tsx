"use client";

import { useState } from "react";
import Link from "next/link";
import { MAX_COLUMNS, MAX_HELP, MAX_LABEL, type ColumnId, type CustomColumn } from "@/lib/evidence/model";
import { addEvidenceColumn, removeEvidenceColumn, updateEvidenceColumn } from "./actions";

const input = "mt-1 w-full rounded-md border border-navy/25 bg-white px-3 py-2 text-sm text-navy";
const small = "min-h-8 rounded-md border border-navy/25 bg-white px-2.5 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt disabled:opacity-50";

/** The project's own columns: add, rename and remove. Columns stay after a plan ends; only adding more needs a paid plan. */
export function ColumnsPanel({ studyId, custom, canAdd, onAdded, onChanged, onRemoved }: {
  studyId: string; custom: CustomColumn[]; canAdd: boolean; onAdded: (c: CustomColumn) => void; onChanged: (c: CustomColumn) => void; onRemoved: (id: ColumnId) => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const [help, setHelp] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reset = () => { setEditing(null); setLabel(""); setHelp(""); };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    const r = editing ? await updateEvidenceColumn(studyId, editing, label, help) : await addEvidenceColumn(studyId, label, help);
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    if (editing) onChanged(r.column); else onAdded(r.column);
    reset();
  }
  async function remove(id: CustomColumn["id"]) {
    setBusy(true); setError(null);
    const r = await removeEvidenceColumn(studyId, id);
    setBusy(false); setRemoving(null);
    if (!r.ok) { setError(r.error); return; }
    if (editing === id) reset();
    onRemoved(id);
  }

  const full = custom.length >= MAX_COLUMNS;
  return (
    <div className="mt-3 rounded-md border border-line bg-white p-4">
      {custom.length > 0 && (
        <ul className="mb-4 divide-y divide-line rounded-md border border-line" aria-label="Your columns">
          {custom.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm text-navy">
              <span className="min-w-0 flex-1"><span className="font-medium">{c.label}</span>{c.help && <span className="block text-xs text-navy/65">{c.help}</span>}</span>
              {removing === c.id ? (
                <>
                  <span className="text-xs text-red-700">Its notes go from every row.</span>
                  <button type="button" disabled={busy} onClick={() => void remove(c.id)} className="min-h-8 rounded-md border border-red-300 px-2.5 text-xs text-red-700 hover:bg-red-50">Remove</button>
                  <button type="button" onClick={() => setRemoving(null)} className="text-xs text-navy/60 underline">Keep</button>
                </>
              ) : (
                <>
                  <button type="button" className={small} aria-label={`Edit ${c.label}`} onClick={() => { setEditing(c.id); setLabel(c.label); setHelp(c.help); setError(null); }}>Edit</button>
                  <button type="button" className={small} aria-label={`Remove ${c.label}`} onClick={() => setRemoving(c.id)}>Remove</button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing || (canAdd && !full) ? (
        <form onSubmit={(e) => void save(e)} className="max-w-md space-y-3">
          <label className="block text-xs font-medium text-navy/70">{editing ? "Column name" : "New column"}
            <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={MAX_LABEL} required placeholder="Prevalence (95% CI)" className={input} /></label>
          <label className="block text-xs font-medium text-navy/70">What to look for (optional)
            <input value={help} onChange={(e) => setHelp(e.target.value)} maxLength={MAX_HELP} placeholder="Prevalence of any retinopathy, with its confidence interval" className={input} /></label>
          <div className="flex gap-2">
            <button type="submit" disabled={busy || !label.trim()} className="rounded-md bg-cobalt px-4 py-2 text-sm font-medium text-white hover:bg-cobalt-dark disabled:opacity-50">{busy ? "Saving..." : editing ? "Save" : "Add column"}</button>
            {editing && <button type="button" onClick={reset} className={small}>Cancel</button>}
          </div>
        </form>
      ) : full ? <p className="text-sm text-navy/70">A table can have up to {MAX_COLUMNS} columns of your own.</p>
        : <p className="text-sm text-navy/75">Adding your own columns is part of the paid plans. <Link href="/pricing" className="text-cobalt underline">See plans</Link></p>}
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    </div>
  );
}
