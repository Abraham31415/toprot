// Multiple imputation by chained equations (Data Studio follow-up, PR E), and Rubin's rules for pooling.
//
// Each variable with missing values is filled in turn from a model of the others, over several rounds, so the filled values reflect
// the relationships in the data. This is done m times with random draws, giving m completed datasets. An analysis is run on each, and
// the m estimates are pooled: the pooled standard error adds the spread between datasets to the average within-dataset error, so the
// uncertainty from the missing values is kept. Methods follow van Buuren's mice (R): predictive mean matching for continuous
// variables, logistic regression for binary variables and multinomial (one-against-the-rest) logistic regression for categories,
// each with the model's coefficients drawn from their sampling distribution. Deterministic for a given seed. Pure, for tests.

import { tCdf, tPpf } from "@/lib/stats/dist";
import { AnalysisError } from "./common";
import { logistic } from "./regression";
import { qrLeastSquares, type Mat } from "./linalg";
import { mulberry32 } from "./resample";
import { isMissing, nRows, type Cell, type Dataset } from "../types";

export type ImputeKind = "pmm" | "logreg" | "polyreg";
export type MiceResult = { datasets: Dataset[]; methods: Record<string, ImputeKind>; missing: Record<string, number>; fallbacks: string[] };

type Rng = () => number;
function normal(r: Rng): number { let u = 0; while (u === 0) u = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r()); }
function chi2Draw(df: number, r: Rng): number {
  if (df > 200) return Math.max(1e-9, df + Math.sqrt(2 * df) * normal(r));
  let s = 0; for (let i = 0; i < df; i++) s += normal(r) ** 2; return Math.max(s, 1e-9);
}

/** Lower Cholesky factor of a symmetric positive semi-definite matrix, with a small ridge when it is nearly singular. */
export function cholesky(A: Mat): Mat {
  const n = A.length;
  for (let jitter = 0; jitter < 6; jitter++) {
    const eps = jitter ? 1e-10 * 10 ** jitter * Math.max(...A.map((r, i) => Math.abs(r[i])), 1) : 0;
    const L: Mat = Array.from({ length: n }, () => new Array<number>(n).fill(0));
    let ok = true;
    for (let i = 0; i < n && ok; i++) for (let j = 0; j <= i; j++) {
      let s = A[i][j] + (i === j ? eps : 0);
      for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
      if (i === j) { if (s <= 0) { ok = false; break; } L[i][j] = Math.sqrt(s); } else L[i][j] = s / L[j][j];
    }
    if (ok) return L;
  }
  throw new AnalysisError("An imputation model is unstable (its predictors are almost identical). Leave out a helper variable.");
}
const drawMvn = (mean: number[], cov: Mat, r: Rng) => { const L = cholesky(cov); const z = mean.map(() => normal(r)); return mean.map((m, i) => m + L[i].reduce((s, v, k) => s + v * z[k], 0)); };
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

type Col = { name: string; j: number; kind: "num" | "cat"; levels: string[]; raw: Cell[] };

/**
 * Makes m completed datasets. `vars` are the variables to use in the imputation models; those with missing values are filled, the
 * rest only predict. Every row is kept. Throws when a variable cannot be imputed (text with many values, or nothing observed).
 */
export function imputeChained(d: Dataset, vars: string[], opts: { m: number; iterations: number; seed: number; donors?: number }): MiceResult {
  const n = nRows(d);
  const donors = opts.donors ?? 5;
  const cols: Col[] = vars.map((name) => {
    const j = d.variables.findIndex((v) => v.name === name);
    if (j < 0) throw new AnalysisError(`Variable "${name}" does not exist.`);
    const v = d.variables[j];
    const present = d.columns[j].filter((c) => !isMissing(v, c));
    if (!present.length) throw new AnalysisError(`${name} has no observed values, so it cannot be imputed.`);
    const levels = [...new Set(present.map(String))].sort((a, b) => (Number.isFinite(Number(a)) && Number.isFinite(Number(b)) ? Number(a) - Number(b) : a.localeCompare(b)));
    const isNum = v.type === "numeric" && v.measure === "scale" && levels.length > 2;
    if (!isNum && levels.length > 20) throw new AnalysisError(`${name} has ${levels.length} categories; imputation handles up to 20. Group them first, or treat it as a number.`);
    return { name, j, kind: isNum ? "num" : "cat", levels, raw: d.columns[j] };
  });
  const missRows = cols.map((c) => c.raw.map((cell, i) => (isMissing(d.variables[c.j], cell) ? i : -1)).filter((i) => i >= 0));
  const methods: Record<string, ImputeKind> = {}, missing: Record<string, number> = {};
  cols.forEach((c, k) => { missing[c.name] = missRows[k].length; if (missRows[k].length) methods[c.name] = c.kind === "num" ? "pmm" : c.levels.length === 2 ? "logreg" : "polyreg"; });
  if ((n * cols.length * opts.m * opts.iterations) > 4e8) throw new AnalysisError("This imputation is too large to run here. Use fewer imputations, fewer rounds or fewer helper variables.");
  const fallbacks = new Set<string>();

  const datasets: Dataset[] = [];
  for (let imp = 0; imp < opts.m; imp++) {
    const r = mulberry32((opts.seed + 7919 * (imp + 1)) >>> 0);
    // Working values: numbers as they are, categories as their level's index.
    const work: number[][] = cols.map((c) => c.raw.map((cell) => (isMissing(d.variables[c.j], cell) ? NaN : c.kind === "num" ? (cell as number) : c.levels.indexOf(String(cell)))));
    // Start each gap with a random observed value.
    cols.forEach((c, k) => { const obs = work[k].filter((x) => !Number.isNaN(x)); for (const i of missRows[k]) work[k][i] = obs[Math.floor(r() * obs.length)]; });
    const design = (target: number, rows: number[]): Mat => rows.map((i) => {
      const row = [1];
      cols.forEach((c, k) => {
        if (k === target) return;
        if (c.kind === "num") row.push(work[k][i]);
        else for (let l = 1; l < c.levels.length; l++) row.push(work[k][i] === l ? 1 : 0);
      });
      return row;
    });
    for (let it = 0; it < opts.iterations; it++) {
      cols.forEach((c, k) => {
        if (!missRows[k].length) return;
        const miss = new Set(missRows[k]);
        const obsRows = Array.from({ length: n }, (_, i) => i).filter((i) => !miss.has(i));
        const Xo = design(k, obsRows), Xm = design(k, missRows[k]);
        if (c.kind === "num") pmm(Xo, obsRows.map((i) => work[k][i]), Xm, missRows[k], work[k], donors, r, () => fallbacks.add(c.name));
        else if (c.levels.length === 2) logreg(Xo, obsRows.map((i) => work[k][i]), Xm, missRows[k], work[k], r, () => fallbacks.add(c.name));
        else polyreg(Xo, obsRows.map((i) => work[k][i]), Xm, missRows[k], work[k], c.levels.length, r, () => fallbacks.add(c.name));
      });
    }
    // A completed copy of the dataset: filled values replace the gaps, in the variable's own type.
    const columns = d.columns.map((col) => [...col]);
    cols.forEach((c, k) => {
      for (const i of missRows[k]) {
        const x = work[k][i];
        columns[c.j][i] = c.kind === "num" ? x : d.variables[c.j].type === "numeric" ? Number(c.levels[x]) : c.levels[x];
      }
    });
    datasets.push({ variables: d.variables.map((v) => ({ ...v })), columns });
  }
  return { datasets, methods, missing, fallbacks: [...fallbacks] };
}

/** Predictive mean matching: a drawn regression predicts each gap, which takes the observed value of one of the closest donors. */
function pmm(Xo: Mat, yo: number[], Xm: Mat, rows: number[], out: number[], donors: number, r: Rng, fallback: () => void) {
  const fit = qrLeastSquares(Xo, yo);
  const df = Xo.length - Xo[0].length;
  if (!fit || df < 1) { fallback(); for (const i of rows) out[i] = yo[Math.floor(r() * yo.length)]; return; }
  const yhatO = Xo.map((x) => x.reduce((s, v, j) => s + v * fit.beta[j], 0));
  const sse = yo.reduce((s, y, i) => s + (y - yhatO[i]) ** 2, 0);
  const sigma2 = sse / chi2Draw(df, r);
  const betaStar = drawMvn(fit.beta, fit.xtxInv.map((row) => row.map((v) => v * sigma2)), r);
  const order = yhatO.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  rows.forEach((i, k) => {
    const pred = Xm[k].reduce((s, v, j) => s + v * betaStar[j], 0);
    // The donors are the observed rows whose predictions are nearest; binary search, then widen both ways.
    let lo = 0, hi = order.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (order[mid][0] < pred) lo = mid + 1; else hi = mid; }
    let a = lo - 1, b = lo;
    const pool: number[] = [];
    while (pool.length < Math.min(donors, order.length)) {
      if (b >= order.length || (a >= 0 && pred - order[a][0] <= order[b][0] - pred)) { pool.push(order[a][1]); a--; } else { pool.push(order[b][1]); b++; }
    }
    out[i] = yo[pool[Math.floor(r() * pool.length)]];
  });
}

/** Logistic regression with drawn coefficients; each gap gets 1 with the predicted probability. */
function logreg(Xo: Mat, yo: number[], Xm: Mat, rows: number[], out: number[], r: Rng, fallback: () => void) {
  let beta: number[];
  try {
    const m = logistic(Xo, yo);
    beta = drawMvn(m.beta, m.cov, r);
  } catch {
    // Perfect prediction or too few events: fall back to the observed proportion.
    fallback();
    const p = yo.reduce((s, y) => s + y, 0) / yo.length;
    for (const i of rows) out[i] = r() < p ? 1 : 0;
    return;
  }
  rows.forEach((i, k) => { out[i] = r() < sigmoid(Xm[k].reduce((s, v, j) => s + v * beta[j], 0)) ? 1 : 0; });
}

/** Categories: a drawn logistic model for each category against the rest, normalised into probabilities, then one draw per gap. */
function polyreg(Xo: Mat, yo: number[], Xm: Mat, rows: number[], out: number[], levels: number, r: Rng, fallback: () => void) {
  const betas: (number[] | null)[] = [];
  for (let l = 0; l < levels; l++) {
    try { const m = logistic(Xo, yo.map((y) => (y === l ? 1 : 0))); betas.push(drawMvn(m.beta, m.cov, r)); } catch { betas.push(null); }
  }
  const freq = Array.from({ length: levels }, (_, l) => yo.filter((y) => y === l).length / yo.length);
  if (betas.some((b) => b === null)) fallback();
  rows.forEach((i, k) => {
    const p = betas.map((b, l) => (b ? sigmoid(Xm[k].reduce((s, v, j) => s + v * b[j], 0)) : freq[l]));
    const tot = p.reduce((s, x) => s + x, 0);
    let u = r() * tot, l = 0;
    while (l < levels - 1 && u > p[l]) { u -= p[l]; l++; }
    out[i] = l;
  });
}

export type Pooled = { est: number; se: number; df: number; lo: number; hi: number; p: number; fmi: number; riv: number };

/**
 * Rubin's rules for one parameter from m estimates and their squared standard errors, with the Barnard-Rubin small-sample degrees
 * of freedom (dfCom is the complete-data degrees of freedom; Infinity for large-sample models). As mice::pool in R.
 */
export function rubin(est: number[], variance: number[], dfCom: number, conf = 0.95): Pooled {
  const m = est.length;
  if (m < 2) throw new AnalysisError("Pooling needs at least two imputations.");
  const q = est.reduce((s, x) => s + x, 0) / m;
  const u = variance.reduce((s, x) => s + x, 0) / m;
  const b = est.reduce((s, x) => s + (x - q) ** 2, 0) / (m - 1);
  const t = u + (1 + 1 / m) * b;
  const lambda = t > 0 ? ((1 + 1 / m) * b) / t : 0;
  const riv = u > 0 ? ((1 + 1 / m) * b) / u : 0;
  const dfOld = lambda > 0 ? (m - 1) / lambda ** 2 : Infinity;
  const dfObs = Number.isFinite(dfCom) ? ((dfCom + 1) / (dfCom + 3)) * dfCom * (1 - lambda) : Infinity;
  const df = !Number.isFinite(dfOld) && !Number.isFinite(dfObs) ? 1e6 : 1 / ((Number.isFinite(dfOld) ? 1 / dfOld : 0) + (Number.isFinite(dfObs) ? 1 / dfObs : 0));
  const se = Math.sqrt(t);
  const crit = tPpf(1 - (1 - conf) / 2, df);
  const stat = se > 0 ? q / se : 0;
  const fmi = (riv + 2 / (df + 3)) / (riv + 1);
  return { est: q, se, df, lo: q - crit * se, hi: q + crit * se, p: Math.min(1, 2 * tCdf(-Math.abs(stat), df)), fmi: Math.max(0, Math.min(1, fmi)), riv };
}
