"use client";

import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { STATUS_LABEL, checklistCsv, getChecklist, tally, type ItemStatus } from "@/lib/checklists/data";
import { saveChecklistItem } from "./actions";

export type SavedRow = { key: string; status: ItemStatus; location: string; note: string };

const STATUSES = Object.keys(STATUS_LABEL) as ItemStatus[];

export function ChecklistEditor({ studyId, checklistId, saved, canWrite, headings = [] }: { studyId: string; checklistId: string; saved: SavedRow[]; canWrite: boolean; /** Manuscript headings offered as places an item is reported. */ headings?: string[] }) {
  const checklist = getChecklist(checklistId)!;
  const [rows, setRows] = useState(() => new Map(saved.map((r) => [r.key, r])));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const counts = useMemo(() => tally(checklist, new Map([...rows].map(([k, r]) => [k, r.status]))), [checklist, rows]);

  async function save(key: string, patch: Partial<SavedRow>) {
    const cur = rows.get(key) ?? { key, status: "missing" as ItemStatus, location: "", note: "" };
    const next = { ...cur, ...patch };
    setRows((m) => new Map(m).set(key, next));
    setBusy(key); setError(null);
    const r = await saveChecklistItem(studyId, checklist.id, key, next);
    setBusy(null);
    if (!r.ok) { setError(r.error); setRows((m) => new Map(m).set(key, cur)); }
  }

  function download() {
    const blob = new Blob([checklistCsv(checklist, rows)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `${checklist.name}_checklist.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  return (
    <section className="mt-6 rounded-md border border-line bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl">
          <h2 className="text-base font-semibold text-navy">{checklist.name}: {checklist.fullName}</h2>
          <p className="mt-1 text-sm text-navy/65">For: {checklist.forDesigns}.</p>
          <p className="mt-1 text-xs text-navy/60">
            {checklist.citation} <a className="text-cobalt underline" href={`https://doi.org/${checklist.doi}`} target="_blank" rel="noopener noreferrer">doi:{checklist.doi}</a>.{" "}
            <a className="text-cobalt underline" href={checklist.url} target="_blank" rel="noopener noreferrer">Official checklist (EQUATOR Network)</a>.
          </p>
        </div>
        <button type="button" onClick={download} className="inline-flex items-center gap-2 rounded-md border border-navy/25 bg-white px-3 py-2 text-sm text-navy hover:border-cobalt">
          <Download className="h-4 w-4" aria-hidden="true" />Download CSV
        </button>
      </div>
      <p className="mt-3 text-sm text-navy/75" role="status">
        {checklist.items.length} items: {counts.reported} reported, {counts.not_applicable} not applicable, {counts.unsure} unsure, {counts.missing} not yet reported.
      </p>
      {!canWrite && <p className="mt-2 text-sm text-navy/60">You can read this checklist. Only the project owner and editors can change it.</p>}
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}

      <div className="overflow-x-auto"><table className="mt-4 w-full text-sm">
        <thead>
          <tr className="border-b border-line text-left text-xs text-navy/60">
            <th scope="col" className="w-12 py-2">Item</th><th scope="col" className="py-2">Topic</th><th scope="col" className="w-44 py-2">Status</th><th scope="col" className="w-56 py-2">Where reported</th>
          </tr>
        </thead>
        <tbody>
          {checklist.items.map((it, i) => {
            const r = rows.get(it.key);
            const head = i === 0 || checklist.items[i - 1].section !== it.section ? it.section : null;
            return [
              head && <tr key={`s-${it.key}`}><th colSpan={4} scope="colgroup" className="pt-4 pb-1 text-left text-xs font-semibold uppercase tracking-wide text-navy/60">{head}</th></tr>,
              <tr key={it.key} className="border-b border-line align-top">
                <td className="py-2 font-medium text-navy">{it.key}</td>
                <td className="py-2 pr-3 text-navy/85">
                  {it.topic}
                  {(canWrite || r?.note) && (
                    <textarea aria-label={`Note for item ${it.key}`} defaultValue={r?.note ?? ""} disabled={!canWrite} maxLength={1000} rows={1} placeholder="Note (optional)"
                      onBlur={(e) => { if (e.target.value !== (r?.note ?? "")) void save(it.key, { note: e.target.value }); }}
                      className="mt-1 block w-full rounded border border-line px-2 py-1 text-xs text-navy disabled:bg-transparent" />
                  )}
                </td>
                <td className="py-2 pr-3">
                  <select aria-label={`Status of item ${it.key}`} value={r?.status ?? "missing"} disabled={!canWrite || busy === it.key}
                    onChange={(e) => void save(it.key, { status: e.target.value as ItemStatus })}
                    className="w-full rounded border border-line bg-white px-2 py-1 text-sm text-navy">
                    {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
                  </select>
                </td>
                <td className="py-2">
                  <input aria-label={`Where item ${it.key} is reported`} list={headings.length ? "ck-headings" : undefined} defaultValue={r?.location ?? ""} disabled={!canWrite} maxLength={200} placeholder={headings.length ? "Choose a heading or type" : "e.g. Methods, page 6"}
                    onBlur={(e) => { if (e.target.value !== (r?.location ?? "")) void save(it.key, { location: e.target.value }); }}
                    className="w-full rounded border border-line px-2 py-1 text-sm text-navy disabled:bg-transparent" />
                </td>
              </tr>,
            ];
          })}
        </tbody>
      </table></div>
    {headings.length > 0 && <datalist id="ck-headings">{headings.map((h) => <option key={h} value={h} />)}</datalist>}
      </section>
  );
}
