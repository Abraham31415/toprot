"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { RELATION_LABEL, type LineageEntry, type Validation, type VersionDiff } from "@/lib/datastudio/lineage";
import { compareVersions, deleteDatasetLink, recordDatasetLink, validateVersion } from "../../lineage-actions";

export type VersionOption = { id: string; datasetId: string; label: string };

const fmt = (n: number | null, d = 2) => (n == null ? "" : n.toLocaleString("en-GB", { maximumFractionDigits: d }));
const box = "mt-6 rounded-md border border-line bg-white p-5";
const btn = "rounded border border-navy/25 px-3 py-1.5 text-sm text-navy hover:border-cobalt disabled:opacity-50";
const select = "rounded border border-navy/25 bg-white px-2 py-1.5 text-sm";

export function LineageView({ studyId, datasetId, currentVersionId, entries, options, names, canWrite }: {
  studyId: string; datasetId: string; currentVersionId: string | null; entries: LineageEntry[]; options: VersionOption[]; names: Record<string, string>; canWrite: boolean;
}) {
  const router = useRouter();
  const own = options.filter((o) => o.datasetId === datasetId);
  const [a, setA] = useState(own[1]?.id ?? own[0]?.id ?? "");
  const [b, setB] = useState(own[0]?.id ?? "");
  const [key, setKey] = useState("");
  const [diff, setDiff] = useState<VersionDiff | null>(null);
  const [validation, setValidation] = useState<Validation | null>(null);
  const [vVersion, setVVersion] = useState(currentVersionId ?? own[0]?.id ?? "");
  const [linkFrom, setLinkFrom] = useState("");
  const [linkTo, setLinkTo] = useState(currentVersionId ?? own[0]?.id ?? "");
  const [relation, setRelation] = useState("derived_from");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const byId = new Map(options.map((o) => [o.id, o]));

  async function run<T>(what: string, f: () => Promise<{ ok: true; data: T } | { ok: false; error: string }>, done: (d: T) => void) {
    setBusy(what); setError(null);
    const r = await f();
    setBusy(null);
    if (!r.ok) { setError(r.error); return; }
    done(r.data);
  }
  const compare = () => {
    const va = byId.get(a), vb = byId.get(b);
    if (!va || !vb) return;
    void run("compare", () => compareVersions(studyId, { datasetId: va.datasetId, versionId: va.id }, { datasetId: vb.datasetId, versionId: vb.id }, key.trim() || null), setDiff);
  };

  return (
    <div>
      {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}

      <section aria-labelledby="cmp-h" className={box}>
        <h2 id="cmp-h" className="font-medium text-navy">Compare two versions</h2>
        <div className="mt-3 flex flex-wrap items-end gap-3 text-sm">
          <label className="flex flex-col gap-1">Older<select className={select} value={a} onChange={(e) => setA(e.target.value)}>{options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select></label>
          <label className="flex flex-col gap-1">Newer<select className={select} value={b} onChange={(e) => setB(e.target.value)}>{options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select></label>
          <label className="flex flex-col gap-1">Match rows on (optional)<input className={select} value={key} onChange={(e) => setKey(e.target.value)} placeholder="ID column" maxLength={64} /></label>
          <button type="button" className={btn} disabled={!!busy || !a || !b || a === b} onClick={compare}>{busy === "compare" ? "Comparing" : "Compare"}</button>
        </div>
        {diff && (
          <div className="mt-4 text-sm" aria-live="polite">
            <p>Rows: {fmt(diff.rowsA, 0)} then {fmt(diff.rowsB, 0)}.{diff.key ? ` Matched on "${diff.key}": ${fmt(diff.rowsAdded, 0)} added, ${fmt(diff.rowsRemoved, 0)} removed, ${fmt(diff.rowsChanged, 0)} changed.` : " No ID column was unique and complete in both versions, so rows were not matched; column summaries are compared below."}</p>
            {diff.added.length > 0 && <p>Columns added: {diff.added.join(", ")}.</p>}
            {diff.removed.length > 0 && <p>Columns removed: {diff.removed.join(", ")}.</p>}
            {diff.typeChanged.map((t) => <p key={t.name}>Type of {t.name} changed from {t.from} to {t.to}.</p>)}
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-xs">
                <thead><tr className="border-b border-line text-left text-navy/60"><th scope="col" className="py-1.5">Column</th><th scope="col">Missing</th><th scope="col">Distinct values</th><th scope="col">Mean</th>{diff.key && <th scope="col">Cells changed</th>}</tr></thead>
                <tbody>
                  {diff.columns.map((c) => {
                    const changed = c.missingA !== c.missingB || c.distinctA !== c.distinctB || c.meanA !== c.meanB || (c.cellsChanged ?? 0) > 0;
                    return (
                      <tr key={c.name} className={`border-b border-line/60 ${changed ? "bg-amber-50" : ""}`}>
                        <td className="py-1.5 font-medium">{c.name}</td>
                        <td>{fmt(c.missingA, 0)} / {fmt(c.missingB, 0)}</td>
                        <td>{fmt(c.distinctA, 0)} / {fmt(c.distinctB, 0)}</td>
                        <td>{c.meanA == null && c.meanB == null ? "" : `${fmt(c.meanA, 4)} / ${fmt(c.meanB, 4)}`}</td>
                        {diff.key && <td>{fmt(c.cellsChanged, 0)}</td>}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p className="type-caption mt-1">Each cell shows older / newer. Highlighted rows differ.</p>
            </div>
          </div>
        )}
      </section>

      <section aria-labelledby="val-h" className={box}>
        <h2 id="val-h" className="font-medium text-navy">Validate against the protocol</h2>
        <p className="mt-1 text-sm text-navy/65">Checks the columns linked on the <a href={`/studies/${studyId}/data/mapping`} className="text-primary underline">protocol mapping</a> page: type, missing values, codes and valid ranges.</p>
        <div className="mt-3 flex flex-wrap items-end gap-3 text-sm">
          <label className="flex flex-col gap-1">Version<select className={select} value={vVersion} onChange={(e) => setVVersion(e.target.value)}>{own.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select></label>
          <button type="button" className={btn} disabled={!!busy || !vVersion} onClick={() => void run("validate", () => validateVersion(studyId, datasetId, vVersion), setValidation)}>{busy === "validate" ? "Checking" : "Validate"}</button>
        </div>
        {validation && (
          <div className="mt-4 text-sm" aria-live="polite">
            {!validation.rows.length ? <p>No protocol variables are linked to this dataset yet.</p> : (
              <ul className="space-y-2">
                {validation.rows.map((r) => (
                  <li key={r.slug} className="rounded border border-line p-2">
                    <p><span className={r.status === "ok" ? "text-green-800" : r.status === "issue" ? "text-red-700" : "text-amber-800"}>{r.status === "ok" ? "Matches" : r.status === "issue" ? "Does not match" : "Check"}</span>: {r.name} (column {r.column})</p>
                    {r.notes.map((n) => <p key={n} className="text-navy/70">{n}</p>)}
                  </li>
                ))}
              </ul>
            )}
            {validation.unmapped.length > 0 && <p className="mt-2 text-navy/65">Not linked to a column in this project: {validation.unmapped.map((u) => u.name).join(", ")}.</p>}
          </div>
        )}
      </section>

      <section aria-labelledby="lin-h" className={box}>
        <h2 id="lin-h" className="font-medium text-navy">Lineage</h2>
        <ol className="mt-3 space-y-3 text-sm">
          {entries.map((e) => (
            <li key={e.id} className="border-l-2 border-cobalt/40 pl-3">
              <p className="font-medium text-ink">Version {e.versionNo}{e.id === currentVersionId ? " (current)" : ""}<span className="type-caption ml-2">{new Date(e.createdAt).toLocaleString("en-GB")} · {fmt(e.rows, 0)} rows × {fmt(e.cols, 0)} variables</span></p>
              {e.description && <p className="text-navy/70">{e.description}</p>}
              {e.parentId && <p className="type-caption">Made from version {entries.find((x) => x.id === e.parentId)?.versionNo ?? "?"} of this dataset.</p>}
              {e.from.map(({ link, version }) => (
                <p key={link.id} className="type-caption">
                  {RELATION_LABEL[link.relation] ?? link.relation} {version ? `${names[version.datasetId] ?? "another dataset"}, version ${version.versionNo}` : "a deleted dataset"}{link.note ? `: ${link.note}` : ""}
                  {canWrite && <button type="button" className="ml-2 text-red-700 underline" disabled={!!busy} onClick={() => void run("del", () => deleteDatasetLink(studyId, link.id), () => router.refresh())}>Remove</button>}
                </p>
              ))}
              {e.to.map(({ link, version }) => (
                <p key={link.id} className="type-caption">Used to make {version ? `${names[version.datasetId] ?? "another dataset"}, version ${version.versionNo}` : "a deleted dataset"} ({(RELATION_LABEL[link.relation] ?? link.relation).toLowerCase()} this version)</p>
              ))}
            </li>
          ))}
        </ol>

        {canWrite && (
          <div className="mt-5 border-t border-line pt-4">
            <h3 className="text-sm font-medium text-navy">Record where a version came from</h3>
            <p className="type-caption">Merging and appending record this automatically. Use this when a dataset was made from another outside Data Studio.</p>
            <div className="mt-2 flex flex-wrap items-end gap-3 text-sm">
              <label className="flex flex-col gap-1">This version<select className={select} value={linkTo} onChange={(e) => setLinkTo(e.target.value)}>{own.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select></label>
              <label className="flex flex-col gap-1">Relation<select className={select} value={relation} onChange={(e) => setRelation(e.target.value)}>{Object.entries(RELATION_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
              <label className="flex flex-col gap-1">Source<select className={select} value={linkFrom} onChange={(e) => setLinkFrom(e.target.value)}><option value="">Choose a version</option>{options.filter((o) => o.datasetId !== datasetId).map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select></label>
              <label className="flex flex-col gap-1">Note<input className={select} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Optional" /></label>
              <button type="button" className={btn} disabled={!!busy || !linkFrom || !linkTo}
                onClick={() => void run("link", () => recordDatasetLink(studyId, linkFrom, linkTo, relation, note), () => { setNote(""); setLinkFrom(""); router.refresh(); })}>Record</button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
