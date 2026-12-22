// Missing data, looked at closely (Data Studio follow-up, cleaning PR): which variables go missing together, whether missingness
// differs between groups, how rows with missing values differ from complete rows, and why values are missing (Don't know, Refused,
// Not applicable or blank). It describes; it never fills anything in. Pure, for tests.

import { pearsonChi2 } from "./engine/categorical";
import { isMissing, nRows, type Cell, type Dataset, type Variable } from "./types";

/** Why one value is missing: the label of its missing code (Don't know, Refused, Not applicable), or Blank. Null when not missing. */
export function missingReason(v: Variable, c: Cell): string | null {
  if (!isMissing(v, c)) return null;
  if (c === null || c === undefined || c === "") return "Blank";
  return v.valueLabels?.[String(c)] ?? `Code ${c}`;
}

/** Counts of each reason a variable's values are missing, largest first. */
export function missingReasons(v: Variable, col: Cell[]): { reason: string; count: number }[] {
  const m = new Map<string, number>();
  for (const c of col) { const r = missingReason(v, c); if (r) m.set(r, (m.get(r) ?? 0) + 1); }
  return [...m.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason));
}

export type MissingPattern = { missing: string[]; count: number; pct: number };

/**
 * Which variables go missing together: each distinct combination of missing variables among those with any missing value, with how
 * many rows have it, most common first (at most `limit`). The pattern with no missing variable is the complete rows.
 */
export function missingPatterns(d: Dataset, limit = 15): { variables: string[]; patterns: MissingPattern[]; others: number } {
  const n = nRows(d);
  const withMissing = d.variables.map((v, j) => ({ v, j })).filter(({ v, j }) => d.columns[j].some((c) => isMissing(v, c)));
  const counts = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const key = withMissing.filter(({ v, j }) => isMissing(v, d.columns[j][i])).map(({ v }) => v.name).join("\u0001");
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const all = [...counts.entries()].map(([k, count]) => ({ missing: k ? k.split("\u0001") : [], count, pct: n ? (100 * count) / n : 0 }))
    .sort((a, b) => b.count - a.count || a.missing.length - b.missing.length);
  const patterns = all.slice(0, limit);
  return { variables: withMissing.map(({ v }) => v.name), patterns, others: all.slice(limit).reduce((s, p) => s + p.count, 0) };
}

export type MissingByGroup = { variable: string; pct: number[]; p: number | null };

/** For each variable with missing values, the percentage missing in each level of a grouping variable, and a chi-square p-value. */
export function missingByGroup(d: Dataset, group: string): { levels: string[]; rows: MissingByGroup[] } {
  const gj = d.variables.findIndex((v) => v.name === group);
  if (gj < 0) return { levels: [], rows: [] };
  const gv = d.variables[gj];
  const levelOf = (i: number) => { const c = d.columns[gj][i]; return isMissing(gv, c) ? null : String(c); };
  const levels = [...new Set(Array.from({ length: nRows(d) }, (_, i) => levelOf(i)).filter((x): x is string => x !== null))].sort().slice(0, 30);
  const label = (k: string) => gv.valueLabels?.[k] ?? k;
  const rows: MissingByGroup[] = [];
  d.variables.forEach((v, j) => {
    if (j === gj || !d.columns[j].some((c) => isMissing(v, c))) return;
    const table = levels.map((l) => { let miss = 0, have = 0; d.columns[j].forEach((c, i) => { if (levelOf(i) === l) { if (isMissing(v, c)) miss++; else have++; } }); return [miss, have]; });
    let p: number | null = null;
    try { if (levels.length > 1) p = pearsonChi2(table).p; } catch { p = null; }
    rows.push({ variable: v.name, pct: table.map(([m, h]) => (m + h ? (100 * m) / (m + h) : 0)), p });
  });
  return { levels: levels.map(label), rows };
}

export type CompleteVsIncomplete = { variable: string; kind: "numeric" | "categorical"; complete: string; incomplete: string; smd: number | null; p: number | null };

/**
 * Rows with no missing value in the analysis variables (complete cases) against rows with at least one, compared on each variable that
 * is itself fully observed: means and the standardised mean difference for numbers, and a chi-square test for categories. Large
 * differences suggest the data are not missing completely at random, so a complete-case analysis may be biased.
 */
export function completeVsIncomplete(d: Dataset, analysisVars: string[]): { complete: number; incomplete: number; rows: CompleteVsIncomplete[] } {
  const idx = analysisVars.map((name) => d.variables.findIndex((v) => v.name === name)).filter((j) => j >= 0);
  const n = nRows(d);
  const isComplete = Array.from({ length: n }, (_, i) => idx.every((j) => !isMissing(d.variables[j], d.columns[j][i])));
  const nc = isComplete.filter(Boolean).length;
  const rows: CompleteVsIncomplete[] = [];
  if (!nc || nc === n) return { complete: nc, incomplete: n - nc, rows };
  d.variables.forEach((v, j) => {
    if (idx.includes(j) || v.role === "id" || d.columns[j].some((c) => isMissing(v, c))) return;
    const a: Cell[] = [], b: Cell[] = [];
    d.columns[j].forEach((c, i) => (isComplete[i] ? a : b).push(c));
    if (v.type === "numeric" && v.measure === "scale") {
      const ms = (x: number[]) => { const m = x.reduce((s, y) => s + y, 0) / x.length; const sd = Math.sqrt(x.reduce((s, y) => s + (y - m) ** 2, 0) / Math.max(x.length - 1, 1)); return { m, sd }; };
      const sa = ms(a as number[]), sb = ms(b as number[]);
      const pooled = Math.sqrt((sa.sd ** 2 + sb.sd ** 2) / 2);
      rows.push({ variable: v.name, kind: "numeric", complete: `${sa.m.toFixed(2)} (${sa.sd.toFixed(2)})`, incomplete: `${sb.m.toFixed(2)} (${sb.sd.toFixed(2)})`, smd: pooled > 0 ? (sa.m - sb.m) / pooled : null, p: null });
    } else {
      const levels = [...new Set([...a, ...b].map(String))];
      if (levels.length < 2 || levels.length > 20) return;
      const top = levels.map((l) => [a.filter((c) => String(c) === l).length, b.filter((c) => String(c) === l).length]).sort((x, y) => y[0] + y[1] - x[0] - x[1])[0];
      const topLevel = levels.find((l) => a.filter((c) => String(c) === l).length === top[0] && b.filter((c) => String(c) === l).length === top[1])!;
      let p: number | null = null;
      try { p = pearsonChi2(levels.map((l) => [a.filter((c) => String(c) === l).length, b.filter((c) => String(c) === l).length])).p; } catch { p = null; }
      const lab = v.valueLabels?.[topLevel] ?? topLevel;
      rows.push({ variable: v.name, kind: "categorical", complete: `${lab}: ${((100 * top[0]) / a.length).toFixed(0)}%`, incomplete: `${lab}: ${((100 * top[1]) / b.length).toFixed(0)}%`, smd: null, p });
    }
  });
  return { complete: nc, incomplete: n - nc, rows };
}
