"use client";

import { useState } from "react";
import { meanSdFromMedian, sdFromCi, sdFromSe } from "@/lib/review/convert";
import type { ExtractionField } from "@/lib/review/extraction";

const field = "w-full rounded-md border border-navy/25 bg-white px-2.5 py-1.5 text-sm text-navy focus:border-cobalt focus:outline-none";
const btn = "inline-flex items-center gap-1.5 rounded-md border border-navy/25 bg-white px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt disabled:opacity-50";
type Kind = "median" | "se" | "ci";
const num = (t: string) => (t.trim() === "" ? null : Number(t.replace(",", ".")));
const round = (x: number) => Number(x.toPrecision(6));

/**
 * Works out a group's mean and SD from what the paper gives instead (median with quartiles or range, a standard error, or a 95%
 * confidence interval of the mean) and puts them into the form's fields. Nothing is saved until the form is saved.
 */
export function MeanSdHelper({ id, fields, onUse }: { id: string; fields: ExtractionField[]; onUse: (key: string, value: string) => void }) {
  const numeric = fields.filter((f) => f.type === "number");
  const [kind, setKind] = useState<Kind>("median");
  const [v, setV] = useState({ median: "", q1: "", q3: "", min: "", max: "", n: "", se: "", lower: "", upper: "", mean: "" });
  const [to, setTo] = useState({ mean: "", sd: "" });
  let result: { mean: number | null; sd: number; note: string } | { error: string } | null = null;
  try {
    const n = num(v.n);
    if (n !== null) {
      if (kind === "median" && num(v.median) !== null) { const r = meanSdFromMedian({ median: num(v.median)!, n, q1: num(v.q1), q3: num(v.q3), min: num(v.min), max: num(v.max) }); result = { mean: r.mean, sd: r.sd, note: r.method }; }
      if (kind === "se" && num(v.se) !== null) result = { mean: num(v.mean), sd: sdFromSe(num(v.se)!, n), note: "SD = SE × √n" };
      if (kind === "ci" && num(v.lower) !== null && num(v.upper) !== null) result = { mean: num(v.mean), sd: sdFromCi(num(v.lower)!, num(v.upper)!, n), note: "SD from the 95% CI of the mean, using the t distribution" };
    }
  } catch (e) { result = { error: (e as Error).message }; }
  const input = (k: keyof typeof v, label: string) => (
    <div><label htmlFor={`${id}-${k}`} className="block text-xs text-navy/70">{label}</label>
      <input id={`${id}-${k}`} inputMode="decimal" className={field} value={v[k]} onChange={(e) => setV((x) => ({ ...x, [k]: e.target.value }))} /></div>
  );
  const ok = result && !("error" in result) ? result : null;
  return (
    <details className="mb-3 rounded-md border border-line bg-paper p-2 text-sm">
      <summary className="cursor-pointer text-xs font-medium text-navy">Convert a median, IQR, range, SE or CI to a mean and SD</summary>
      <div className="mt-2 grid gap-2 sm:grid-cols-3">
        <div className="sm:col-span-3"><label htmlFor={`${id}-kind`} className="block text-xs text-navy/70">The paper reports</label>
          <select id={`${id}-kind`} className={field} value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
            <option value="median">A median, with quartiles (IQR), range, or both</option>
            <option value="se">A mean with its standard error</option>
            <option value="ci">A mean with its 95% confidence interval</option>
          </select></div>
        {kind === "median" ? <>{input("median", "Median")}{input("q1", "25th percentile")}{input("q3", "75th percentile")}{input("min", "Minimum")}{input("max", "Maximum")}</>
          : kind === "se" ? <>{input("mean", "Mean")}{input("se", "Standard error")}</>
          : <>{input("mean", "Mean")}{input("lower", "95% CI lower")}{input("upper", "95% CI upper")}</>}
        {input("n", "Group size")}
      </div>
      {result && "error" in result && <p role="alert" className="mt-2 text-xs text-red-800">{result.error}</p>}
      {ok && (
        <div className="mt-2 space-y-2">
          <p className="text-xs text-navy">{ok.mean !== null ? `Mean ${round(ok.mean)}, ` : ""}SD {round(ok.sd)} <span className="text-navy/60">({ok.note})</span></p>
          <div className="grid gap-2 sm:grid-cols-3">
            {ok.mean !== null && <div><label htmlFor={`${id}-to-mean`} className="block text-xs text-navy/70">Put the mean in</label>
              <select id={`${id}-to-mean`} className={field} value={to.mean} onChange={(e) => setTo((x) => ({ ...x, mean: e.target.value }))}><option value="">Leave it</option>{numeric.map((f) => <option key={f.key} value={f.key}>{f.group ? `${f.group}: ` : ""}{f.label}</option>)}</select></div>}
            <div><label htmlFor={`${id}-to-sd`} className="block text-xs text-navy/70">Put the SD in</label>
              <select id={`${id}-to-sd`} className={field} value={to.sd} onChange={(e) => setTo((x) => ({ ...x, sd: e.target.value }))}><option value="">Leave it</option>{numeric.map((f) => <option key={f.key} value={f.key}>{f.group ? `${f.group}: ` : ""}{f.label}</option>)}</select></div>
            <button type="button" className={`${btn} self-end`} disabled={!to.mean && !to.sd} onClick={() => { if (to.mean && ok.mean !== null) onUse(to.mean, String(round(ok.mean))); if (to.sd) onUse(to.sd, String(round(ok.sd))); }}>Use</button>
          </div>
        </div>
      )}
    </details>
  );
}
