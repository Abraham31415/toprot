// Factorial ANOVA and ANCOVA as linear models. Factors are effect-coded (sum-to-zero, as statsmodels C(x, Sum)) so that Type III sums
// of squares test meaningful hypotheses; Type II sums of squares do not depend on the coding. Each sum of squares is the increase in
// the residual sum of squares when the term's columns are removed from the relevant model, which equals statsmodels anova_lm.

import { fCdf, tCdf, tPpf, tukeyCdf, tukeyPpf } from "@/lib/stats/dist";
import { AnalysisError, levelLabel } from "./common";
import { aliasedColumns, qrLeastSquares, type Mat } from "./linalg";
import { buildDesign, type Design } from "./regression";
import type { Dataset } from "../types";

export type AnovaTerm = { label: string; vars: string[]; columns: number[] };
export type AnovaRow = { label: string; ss: number; df: number; ms: number; f: number; p: number; partialEta2: number };

function sseOf(X: Mat, y: number[], cols: number[]): number {
  const Z = X.map((r) => cols.map((j) => r[j]));
  const r = qrLeastSquares(Z, y);
  if (!r) throw new AnalysisError("A sub-model could not be fitted because its columns are collinear.");
  return y.reduce((s, v, i) => { const f = Z[i].reduce((t, z, j) => t + z * r.beta[j], 0); return s + (v - f) ** 2; }, 0);
}

function subsets<T>(a: T[], minSize: number): T[][] {
  const out: T[][] = [];
  for (let mask = 1; mask < 1 << a.length; mask++) { const s = a.filter((_, i) => mask & (1 << i)); if (s.length >= minSize) out.push(s); }
  return out.sort((x, y) => x.length - y.length);
}

/** Appends product columns for an interaction of existing terms to X (in place) and returns the new term. */
function addInteraction(X: Mat, colNames: string[], parts: AnovaTerm[]): AnovaTerm {
  let combos: { cols: number[]; name: string[] }[] = [{ cols: [], name: [] }];
  for (const t of parts) combos = combos.flatMap((c) => t.columns.map((j) => ({ cols: [...c.cols, j], name: [...c.name, colNames[j]] })));
  const start = X[0].length;
  for (const r of X) for (const c of combos) r.push(c.cols.reduce((s, j) => s * r[j], 1));
  colNames.push(...combos.map((c) => c.name.join(" × ")));
  return { label: parts.map((t) => t.label).join(" × "), vars: parts.flatMap((t) => t.vars), columns: combos.map((_, k) => start + k) };
}

export function factorialAnova(d: Dataset, outcome: string, factors: string[], covariates: string[], opts: { interactions: boolean; ssType: 2 | 3; slopes?: boolean }) {
  if (!factors.length) throw new AnalysisError("Choose at least one factor.");
  if (factors.length > 4) throw new AnalysisError("At most four factors can be analysed together.");
  const overlap = factors.find((f) => covariates.includes(f));
  if (overlap) throw new AnalysisError(`"${overlap}" cannot be both a factor and a covariate.`);
  const des: Design = buildDesign(d, outcome, [...factors.map((name) => ({ name, categorical: true, coding: "sum" as const })), ...covariates.map((name) => ({ name, categorical: false }))]);
  const yj = d.variables.findIndex((v) => v.name === outcome);
  const y = des.rows.map((i) => d.columns[yj][i] as number);
  const X = des.X.map((r) => r.slice());
  const colNames = des.colNames.slice();
  const main: AnovaTerm[] = des.terms.slice(1).map((t) => ({ label: t.label, vars: [t.label], columns: t.columns }));
  const factorTerms = main.filter((t) => factors.includes(t.label));
  const terms: AnovaTerm[] = [...main];
  if (opts.interactions && factors.length > 1) for (const s of subsets(factorTerms, 2)) terms.push(addInteraction(X, colNames, s));
  const n = X.length, p = X[0].length;
  if (n <= p) throw new AnalysisError(`The model has ${p} coefficients but only ${n} complete observations. Use fewer factors or turn off interactions.`);
  const al = aliasedColumns(X);
  if (al.length) {
    const inInteraction = al.some((j) => terms.some((t) => t.vars.length > 1 && t.columns.includes(j)));
    throw new AnalysisError(inInteraction
      ? "Some combinations of factor levels have no observations (empty cells), so the interaction cannot be estimated. Turn off interactions, or combine levels."
      : `Perfect multicollinearity: ${al.map((j) => `"${colNames[j]}"`).join(", ")} is an exact linear combination of other terms.`);
  }
  const all = Array.from({ length: p }, (_, j) => j);
  const sseFull = sseOf(X, y, all);
  const dfE = n - p, mse = sseFull / dfE;
  if (!(mse > 0)) throw new AnalysisError("The model fits the data exactly (no residual variation), so F tests are undefined.");
  const contains = (big: AnovaTerm, small: AnovaTerm) => big !== small && small.vars.every((v) => big.vars.includes(v));
  const rows: AnovaRow[] = terms.map((t) => {
    let ss: number;
    if (opts.ssType === 3) ss = sseOf(X, y, all.filter((j) => !t.columns.includes(j))) - sseFull;
    else {
      const base = [0, ...terms.filter((u) => u !== t && !contains(u, t)).flatMap((u) => u.columns)];
      ss = sseOf(X, y, base) - sseOf(X, y, [...base, ...t.columns]);
    }
    ss = Math.max(0, ss);
    const df = t.columns.length, f = ss / df / mse;
    return { label: t.label, ss, df, ms: ss / df, f, p: 1 - fCdf(f, df, dfE), partialEta2: ss / (ss + sseFull) };
  });
  const ybar = y.reduce((s, v) => s + v, 0) / n;
  const sst = y.reduce((s, v) => s + (v - ybar) ** 2, 0);
  const resid = (() => { const r = qrLeastSquares(X, y)!; return y.map((v, i) => v - X[i].reduce((s, x, j) => s + x * r.beta[j], 0)); })();
  // Homogeneity of regression slopes (ANCOVA): add factor x covariate products to the model and test each one.
  const slopes: { label: string; f: number; df1: number; df2: number; p: number }[] = [];
  if (opts.slopes !== false && covariates.length) {
    const Xs = X.map((r) => r.slice()), cn = colNames.slice();
    const covTerms = main.filter((t) => covariates.includes(t.label));
    const added = factorTerms.flatMap((ft) => covTerms.map((ct) => addInteraction(Xs, cn, [ft, ct])));
    const ps = Xs[0].length;
    if (n > ps && !aliasedColumns(Xs).length) {
      const allS = Array.from({ length: ps }, (_, j) => j);
      const sseS = sseOf(Xs, y, allS), dfS = n - ps;
      for (const t of added) {
        const ss = Math.max(0, sseOf(Xs, y, allS.filter((j) => !t.columns.includes(j))) - sseS);
        const f = ss / t.columns.length / (sseS / dfS);
        slopes.push({ label: t.label, f, df1: t.columns.length, df2: dfS, p: 1 - fCdf(f, t.columns.length, dfS) });
      }
    }
  }
  return { rows, error: { ss: sseFull, df: dfE, ms: mse }, total: { ss: sst, df: n - 1 }, r2: 1 - sseFull / sst, n, p, y, X, colNames, design: des, resid, slopes };
}

// --- Estimated marginal means and adjusted pairwise comparisons --------------------------------------------------------------------
// As R emmeans with its defaults: each level's mean is predicted from the fitted model with the other factors weighted equally and the
// covariates held at their means. With sum-to-zero coding that means 1 for the intercept, the level's own coding row for this factor,
// 0 for every other factor and every interaction, and the mean of each covariate column.

export type MarginalMean = { level: string; emm: number; se: number; df: number; lo: number; hi: number };
export type Pairwise = { a: string; b: string; diff: number; se: number; df: number; t: number; p: number; lo: number; hi: number };

export function marginalMeans(fit: ReturnType<typeof factorialAnova>, d: Dataset, factor: string, covariates: string[], adjust: "tukey" | "bonferroni", conf: number): { means: MarginalMean[]; pairs: Pairwise[] } {
  const { X, y, design, error } = fit;
  const qr = qrLeastSquares(X, y);
  if (!qr) throw new AnalysisError("The model could not be refitted for marginal means.");
  const p = X[0].length, df = error.df, mse = error.ms;
  const term = design.terms.find((t) => t.label === factor);
  if (!term) throw new AnalysisError(`"${factor}" is not a factor in the model.`);
  const covCols = design.terms.filter((t) => covariates.includes(t.label)).flatMap((t) => t.columns);
  const fj = d.variables.findIndex((v) => v.name === factor);
  const ref = design.references.find((r) => r.variable === factor);
  // One coding row per level, read from the design itself so the order and coding always match the fit.
  const levels: { label: string; code: number[] }[] = [];
  const seen = new Set<string>();
  design.rows.forEach((i, k) => {
    const raw = String(d.columns[fj][i]);
    if (seen.has(raw)) return;
    seen.add(raw);
    levels.push({ label: raw, code: term.columns.map((j) => X[k][j]) });
  });
  const labelOf = (raw: string) => levelLabel(d.variables[fj], raw);
  levels.sort((u, v) => (ref?.levels ? ref.levels.indexOf(labelOf(u.label)) - ref.levels.indexOf(labelOf(v.label)) : u.label.localeCompare(v.label, undefined, { numeric: true })));
  const covMean = new Map<number, number>(covCols.map((j) => [j, X.reduce((s, r) => s + r[j], 0) / X.length]));
  const Lof = (code: number[]) => {
    const L = new Array<number>(p).fill(0);
    L[0] = 1;
    term.columns.forEach((j, k) => { L[j] = code[k]; });
    for (const [j, m] of covMean) L[j] = m;
    return L;
  };
  const est = (L: number[]) => L.reduce((s, v, j) => s + v * qr.beta[j], 0);
  const se = (L: number[]) => Math.sqrt(mse * L.reduce((s, a, i) => s + a * L.reduce((t, b, j) => t + qr.xtxInv[i][j] * b, 0), 0));
  const tq = tCritical(conf, df);
  const Ls = levels.map((l) => Lof(l.code));
  const means = levels.map((l, i) => { const e = est(Ls[i]), s = se(Ls[i]); return { level: labelOf(l.label), emm: e, se: s, df, lo: e - tq * s, hi: e + tq * s }; });
  const k = levels.length, m = (k * (k - 1)) / 2;
  const crit = adjust === "tukey" ? tukeyPpf(conf, k, df) / Math.SQRT2 : tCritical(1 - (1 - conf) / m, df);
  const pairs: Pairwise[] = [];
  for (let i = 0; i < k; i++) for (let j = i + 1; j < k; j++) {
    const L = Ls[i].map((v, c) => v - Ls[j][c]);
    const diff = est(L), s = se(L), t = diff / s;
    const p = adjust === "tukey" ? 1 - tukeyCdf(Math.abs(t) * Math.SQRT2, k, df) : Math.min(1, m * 2 * (1 - tCdf(Math.abs(t), df)));
    pairs.push({ a: means[i].level, b: means[j].level, diff, se: s, df, t, p: Math.min(1, Math.max(0, p)), lo: diff - crit * s, hi: diff + crit * s });
  }
  return { means, pairs };
}

/** Two-sided critical value of t: the quantile at (1 + conf) / 2. */
function tCritical(conf: number, df: number): number { return tPpf((1 + conf) / 2, df); }
