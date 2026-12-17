"use client";

import { useMemo, useState } from "react";
import { mappingValid, suggestMappings, type MapDataset, type MapVar } from "@/lib/datastudio/mapping";
import { saveVariableMapping } from "../actions";

type Link = { slug: string; datasetId: string; column: string };
const key = (d: string, c: string) => `${d}::${c}`;

export function MappingEditor({ studyId, vars, datasets, saved, canWrite }: { studyId: string; vars: MapVar[]; datasets: MapDataset[]; saved: Link[]; canWrite: boolean }) {
  const [links, setLinks] = useState(() => new Map(saved.map((s) => [s.slug, s])));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const suggestions = useMemo(() => suggestMappings(vars, datasets), [vars, datasets]);
  const unconfirmed = vars.filter((v) => !links.has(v.slug) && suggestions.has(v.slug));

  async function set(slug: string, value: string) {
    const [datasetId, column] = value ? value.split("::") : [null, null];
    setBusy(slug); setError(null);
    const r = await saveVariableMapping(studyId, slug, datasetId, column);
    setBusy(null);
    if (!r.ok) { setError(r.error); return; }
    setLinks((m) => { const n = new Map(m); if (datasetId && column) n.set(slug, { slug, datasetId, column }); else n.delete(slug); return n; });
  }
  async function acceptAll() {
    for (const v of unconfirmed) { const s = suggestions.get(v.slug)!; await set(v.slug, key(s.datasetId, s.column)); }
  }

  return (
    <section className="mt-6 rounded-md border border-line bg-white p-5">
      <p className="text-sm text-navy/75" role="status">{links.size} of {vars.length} variables linked{unconfirmed.length ? `; ${unconfirmed.length} suggested match${unconfirmed.length === 1 ? "" : "es"} waiting for you to confirm` : ""}.</p>
      {canWrite && unconfirmed.length > 0 && <button type="button" onClick={() => void acceptAll()} disabled={!!busy} className="mt-2 rounded border border-navy/25 px-3 py-1.5 text-sm text-navy hover:border-cobalt disabled:opacity-50">Confirm all {unconfirmed.length} suggested matches</button>}
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      <div className="overflow-x-auto"><table className="mt-4 w-full text-sm">
        <thead><tr className="border-b border-line text-left text-xs text-navy/60"><th scope="col" className="py-2">Protocol variable</th><th scope="col" className="py-2">Type and role</th><th scope="col" className="w-80 py-2">Dataset column</th></tr></thead>
        <tbody>
          {vars.map((v) => {
            const l = links.get(v.slug);
            const s = suggestions.get(v.slug);
            const broken = l && !mappingValid(l, datasets);
            return (
              <tr key={v.slug} className="border-b border-line align-top">
                <td className="py-2"><span className="font-medium text-navy">{v.name}</span><span className="block text-xs text-navy/55">{v.slug}</span></td>
                <td className="py-2 text-navy/70">{v.type}, {v.role}</td>
                <td className="py-2">
                  <select aria-label={`Dataset column for ${v.name}`} value={l ? key(l.datasetId, l.column) : ""} disabled={!canWrite || busy === v.slug} onChange={(e) => void set(v.slug, e.target.value)} className="w-full rounded border border-line bg-white px-2 py-1 text-sm text-navy">
                    <option value="">Not linked</option>
                    {broken && <option value={key(l.datasetId, l.column)}>{l.column} (no longer in the dataset)</option>}
                    {datasets.map((d) => <optgroup key={d.id} label={d.name}>{d.columns.map((c) => <option key={c.name} value={key(d.id, c.name)}>{c.name} ({c.type})</option>)}</optgroup>)}
                  </select>
                  {!l && s && <p className="mt-1 text-xs text-navy/60">Suggested: {datasets.find((d) => d.id === s.datasetId)?.name}, {s.column}{canWrite && <> · <button type="button" className="text-cobalt underline" onClick={() => void set(v.slug, key(s.datasetId, s.column))}>Confirm</button></>}</p>}
                  {broken && <p className="mt-1 text-xs text-red-700">This column is not in the dataset&apos;s current version.</p>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table></div>
    </section>
  );
}
