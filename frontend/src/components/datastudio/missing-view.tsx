"use client";

import { useMemo, useState } from "react";
import { Hint } from "@/components/ds/hint";
import { completeVsIncomplete, missingByGroup, missingPatterns, missingReasons } from "@/lib/datastudio/missing";
import { fmtP } from "@/lib/datastudio/engine/common";
import { isMissing, nRows, type Dataset } from "@/lib/datastudio/types";

/**
 * Missing data at a glance: why values are missing, which variables go missing together, whether missingness differs between groups,
 * and how rows with gaps differ from complete rows. Read only: it helps decide between complete-case analysis and imputation.
 */
export function MissingView({ dataset, onShowRows }: { dataset: Dataset; onShowRows: (label: string, rows: number[]) => void }) {
  const n = nRows(dataset);
  const withMissing = useMemo(() => dataset.variables.map((v, j) => ({ v, j, reasons: missingReasons(v, dataset.columns[j]) })).filter((x) => x.reasons.length), [dataset]);
  const patterns = useMemo(() => missingPatterns(dataset), [dataset]);
  const [group, setGroup] = useState("");
  const byGroup = useMemo(() => (group ? missingByGroup(dataset, group) : null), [dataset, group]);
  const [chosen, setChosen] = useState<string[] | null>(null);
  const analysisVars = chosen ?? withMissing.map((x) => x.v.name);
  const cvi = useMemo(() => completeVsIncomplete(dataset, analysisVars), [dataset, analysisVars]);
  const categorical = dataset.variables.filter((v) => v.measure !== "scale" || v.type !== "numeric");

  if (!withMissing.length) return <p className="type-support">No value in this version is missing.</p>;
  const rowsWhere = (names: string[]) => Array.from({ length: n }, (_, i) => i).filter((i) => {
    const miss = new Set(withMissing.filter(({ v, j }) => isMissing(v, dataset.columns[j][i])).map(({ v }) => v.name));
    return miss.size === names.length && names.every((x) => miss.has(x));
  });

  return (
    <div className="space-y-6">
      <section>
        <h3 className="type-card">Why values are missing</h3>
        <Hint className="mt-1"><p>Missing codes keep their reason: Don&apos;t know, Refused, and Not applicable for a question its skip logic left out. Blank means nothing was recorded. Analyses treat all of them as missing.</p></Hint>
        <ul className="mt-2 divide-y divide-line rounded-control border border-line bg-surface">
          {withMissing.map(({ v, j, reasons }) => {
            const total = reasons.reduce((s, r) => s + r.count, 0);
            return (
              <li key={v.name} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1"><span className="font-medium text-ink">{v.name}</span> <span className="type-caption">{total} of {n} ({((100 * total) / n).toFixed(1)}%)</span>
                  <span className="block text-xs text-ink-soft">{reasons.map((r) => `${r.reason} ${r.count}`).join(" · ")}</span></span>
                <button type="button" className="text-xs text-primary hover:underline" onClick={() => onShowRows(`${v.name} missing`, dataset.columns[j].map((c, i) => (isMissing(v, c) ? i : -1)).filter((i) => i >= 0))}>Show rows</button>
              </li>
            );
          })}
        </ul>
      </section>

      <section>
        <h3 className="type-card">Missing together</h3>
        <p className="type-caption">Each line is a combination of variables missing on the same rows, most common first.</p>
        <ul className="mt-2 divide-y divide-line rounded-control border border-line bg-surface">
          {patterns.patterns.map((p) => (
            <li key={p.missing.join(",") || "none"} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1 text-ink">{p.missing.length ? p.missing.join(", ") : "Nothing missing (complete rows)"}</span>
              <span className="type-caption tabular-nums">{p.count} ({p.pct.toFixed(1)}%)</span>
              {p.missing.length > 0 && <button type="button" className="text-xs text-primary hover:underline" onClick={() => onShowRows(`missing ${p.missing.join(", ")}`, rowsWhere(p.missing))}>Show rows</button>}
            </li>
          ))}
        </ul>
        {patterns.others > 0 && <p className="type-caption mt-1">{patterns.others} more row(s) have rarer combinations.</p>}
      </section>

      <section>
        <h3 className="type-card">Missing by group</h3>
        <label className="type-label mt-1 block max-w-xs">Group
          <select value={group} onChange={(e) => setGroup(e.target.value)} className="mt-1 w-full rounded-control border border-line-strong bg-surface px-2 py-1.5 text-sm">
            <option value="">Choose, for example site or sex…</option>
            {categorical.map((v) => <option key={v.name} value={v.name}>{v.name}</option>)}
          </select>
        </label>
        {byGroup && byGroup.rows.length > 0 && (
          <div className="mt-2 overflow-x-auto rounded-control border border-line">
            <table className="min-w-full text-sm">
              <thead className="bg-surface-soft text-left text-xs"><tr><th scope="col" className="px-3 py-2">Variable</th>{byGroup.levels.map((l) => <th key={l} scope="col" className="px-3 py-2">{l}</th>)}<th scope="col" className="px-3 py-2">p</th></tr></thead>
              <tbody>{byGroup.rows.map((r) => (
                <tr key={r.variable} className="border-t border-line"><td className="px-3 py-1.5">{r.variable}</td>{r.pct.map((x, k) => <td key={k} className="px-3 py-1.5 tabular-nums">{x.toFixed(1)}%</td>)}<td className={`px-3 py-1.5 tabular-nums ${r.p !== null && r.p < 0.05 ? "font-semibold text-warning-ink" : ""}`}>{r.p === null ? "–" : fmtP(r.p)}</td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
        {byGroup && <p className="type-caption mt-1">A small p means missingness differs between groups (chi-square test), so the data are probably not missing completely at random.</p>}
      </section>

      <section>
        <h3 className="type-card">Rows with gaps against complete rows</h3>
        <details className="mt-1 text-sm">
          <summary className="cursor-pointer text-xs text-primary">Variables an analysis needs ({analysisVars.length})</summary>
          <div className="mt-1 flex flex-wrap gap-2">{withMissing.map(({ v }) => (
            <label key={v.name} className="flex items-center gap-1 rounded border border-line px-2 py-1 text-xs"><input type="checkbox" checked={analysisVars.includes(v.name)} onChange={(e) => setChosen(e.target.checked ? [...analysisVars, v.name] : analysisVars.filter((x) => x !== v.name))} />{v.name}</label>
          ))}</div>
        </details>
        <p className="type-caption mt-1">{cvi.complete} complete row(s) and {cvi.incomplete} with a gap in these variables, compared on variables with no missing values.</p>
        {cvi.rows.length > 0 && (
          <ul className="mt-2 divide-y divide-line rounded-control border border-line bg-surface">
            {cvi.rows.map((r) => {
              const flag = (r.smd !== null && Math.abs(r.smd) >= 0.2) || (r.p !== null && r.p < 0.05);
              return (
                <li key={r.variable} className="px-3 py-2 text-sm">
                  <p className="text-ink">{r.variable}{flag && <span className="ml-2 rounded-full bg-warning-bg px-2 py-0.5 text-xs text-warning-ink">Differs</span>}</p>
                  <p className="type-caption">Complete: {r.complete} · With gaps: {r.incomplete}{r.smd !== null ? ` · standardised difference ${r.smd.toFixed(2)}` : r.p !== null ? ` · p ${fmtP(r.p)}` : ""}</p>
                </li>
              );
            })}
          </ul>
        )}
        <p className="type-caption mt-1">Where rows with gaps differ, a complete-case analysis may be biased; multiple imputation using these variables is usually safer.</p>
      </section>
    </div>
  );
}
