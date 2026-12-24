// Meta-analysis: effect sizes from study-level data and inverse-variance pooling with a common-effect (equal-effects) model or a
// random-effects model (DerSimonian-Laird or REML). Formulas follow the R package metafor (Viechtbauer W. Conducting meta-analyses in R
// with the metafor package. J Stat Softw. 2010;36(3):1-48), and meta.test.ts checks every number against metafor 5.2.1 output.
// Deterministic code only: no number here comes from an AI model.

import { chi2Sf, lnGamma, normCdf, zCrit } from "@/lib/stats/dist";

export type Measure = "OR" | "RR" | "RD" | "MD" | "SMD" | "GEN" | "PLO" | "PFT";
export type Model = "EE" | "DL" | "REML";
export type Effect = { yi: number; vi: number };

/** 2x2 table: ai events and bi non-events in group 1, ci and di in group 2. A table with a zero cell gets 0.5 added to every cell (metafor's add = 1/2, to = "only0") for OR and RR. */
export function binaryEffect(measure: "OR" | "RR" | "RD", ai: number, bi: number, ci: number, di: number): Effect {
  if ([ai, bi, ci, di].some((x) => !Number.isFinite(x) || x < 0)) throw new Error("Counts must be zero or positive numbers.");
  if (measure === "RD") {
    const n1 = ai + bi, n2 = ci + di;
    if (n1 <= 0 || n2 <= 0) throw new Error("Each group needs at least one participant.");
    const p1 = ai / n1, p2 = ci / n2;
    return { yi: p1 - p2, vi: (p1 * (1 - p1)) / n1 + (p2 * (1 - p2)) / n2 };
  }
  if (ai === 0 || bi === 0 || ci === 0 || di === 0) { ai += 0.5; bi += 0.5; ci += 0.5; di += 0.5; }
  if (measure === "OR") return { yi: Math.log((ai * di) / (bi * ci)), vi: 1 / ai + 1 / bi + 1 / ci + 1 / di };
  const n1 = ai + bi, n2 = ci + di;
  return { yi: Math.log(ai / n1 / (ci / n2)), vi: 1 / ai - 1 / n1 + 1 / ci - 1 / n2 };
}

/** Two groups summarised by mean, SD and size. MD: raw mean difference. SMD: Hedges' g with the exact small-sample correction and the large-sample variance (metafor's defaults). */
export function continuousEffect(measure: "MD" | "SMD", m1: number, sd1: number, n1: number, m2: number, sd2: number, n2: number): Effect {
  if (![m1, sd1, n1, m2, sd2, n2].every(Number.isFinite)) throw new Error("Means, SDs and sizes must be numbers.");
  if (sd1 < 0 || sd2 < 0 || n1 < 2 || n2 < 2) throw new Error("SDs must be zero or more and each group needs at least two participants.");
  if (measure === "MD") return { yi: m1 - m2, vi: (sd1 * sd1) / n1 + (sd2 * sd2) / n2 };
  const m = n1 + n2 - 2;
  const sp = Math.sqrt(((n1 - 1) * sd1 * sd1 + (n2 - 1) * sd2 * sd2) / m);
  if (!(sp > 0)) throw new Error("The pooled SD is zero, so a standardised difference is not defined.");
  const j = Math.exp(lnGamma(m / 2) - 0.5 * Math.log(m / 2) - lnGamma((m - 1) / 2));
  const yi = (j * (m1 - m2)) / sp;
  return { yi, vi: 1 / n1 + 1 / n2 + (yi * yi) / (2 * (n1 + n2)) };
}

/**
 * One group's proportion (cases out of total), for a meta-analysis of prevalence. PLO: the logit, log(x / (n - x)), with variance
 * 1 / x + 1 / (n - x); a study with 0 or n cases has 0.5 added to the cases and the non-cases (metafor's add = 1/2, to = "only0").
 * PFT: the Freeman-Tukey double arcsine, (asin(sqrt(x / (n + 1))) + asin(sqrt((x + 1) / (n + 1)))) / 2, with variance 1 / (4n + 2),
 * which needs no correction at 0 or n. As metafor's escalc defines them.
 */
export function proportionEffect(measure: "PLO" | "PFT", x: number, n: number): Effect {
  if (!Number.isInteger(x) || !Number.isInteger(n) || x < 0 || n < 1 || x > n) throw new Error("cases and total must be whole numbers, with cases from 0 to the total");
  if (measure === "PFT") return { yi: 0.5 * (Math.asin(Math.sqrt(x / (n + 1))) + Math.asin(Math.sqrt((x + 1) / (n + 1)))), vi: 1 / (4 * n + 2) };
  const a = x === 0 || x === n ? x + 0.5 : x, b = x === 0 || x === n ? n - x + 0.5 : n - x;
  return { yi: Math.log(a / b), vi: 1 / a + 1 / b };
}

/** The proportion for a logit: 1 / (1 + exp(-y)). */
export const invLogit = (y: number) => 1 / (1 + Math.exp(-y));

/**
 * The proportion for a Freeman-Tukey double arcsine value, by Miller's inversion (Miller JJ. Am Stat 1978;32:138), as metafor's
 * transf.ipft does it: 0 below the transform of 0 cases, 1 above the transform of n cases. For a pooled value, n is the harmonic mean
 * of the study sizes (transf.ipft.hm).
 */
export function invFreemanTukey(t: number, n: number): number {
  // The transform of 0 cases and of n cases out of n.
  const lo = 0.5 * Math.asin(Math.sqrt(1 / (n + 1))), hi = 0.5 * (Math.asin(Math.sqrt(n / (n + 1))) + Math.PI / 2);
  if (t <= lo) return 0;
  if (t >= hi) return 1;
  const s = Math.sin(2 * t), c = Math.cos(2 * t);
  const inner = 1 - (s + (s - 1 / s) / n) ** 2;
  return Math.min(1, Math.max(0, 0.5 * (1 - Math.sign(c) * Math.sqrt(Math.max(0, inner)))));
}

/** The harmonic mean of study sizes, which Miller's inversion uses for a pooled Freeman-Tukey value. */
export const harmonicMean = (ns: readonly number[]) => ns.length / ns.reduce((a, n) => a + 1 / n, 0);

export type MetaFit = {
  model: Model; k: number; est: number; se: number; ciLo: number; ciHi: number; z: number; p: number;
  tau2: number; I2: number; H2: number; Q: number; df: number; Qp: number;
  /** Prediction interval for the effect in a new study (random-effects models only). */
  piLo: number | null; piHi: number | null;
  /** Weight of each study in percent. */
  weights: number[];
  iterations?: number;
};

const sum = (a: number[]) => a.reduce((s, x) => s + x, 0);

function reml(y: number[], v: number[], start: number): { tau2: number; iterations: number } {
  // Fisher scoring on the restricted log-likelihood exactly as metafor's rma.uni does it: tau2 += (y'PPy - tr(P)) / tr(PP), the step
  // halved while it would make tau2 negative, stopping when tau2 changes by less than 1e-5 (metafor's default threshold), so the result
  // matches metafor's default output rather than a more tightly converged value.
  const k = y.length;
  let tau2 = Math.max(start, 0);
  for (let it = 1; it <= 100; it++) {
    const w = v.map((vi) => 1 / (vi + tau2));
    const sw = sum(w);
    const P: number[][] = Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => (i === j ? w[i] : 0) - (w[i] * w[j]) / sw));
    const Py = P.map((row) => sum(row.map((x, j) => x * y[j])));
    const trP = sum(P.map((row, i) => row[i]));
    let trPP = 0;
    for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) trPP += P[i][j] * P[j][i];
    let step = (sum(Py.map((x) => x * x)) - trP) / trPP;
    for (let h = 0; tau2 + step < 0 && h < 60; h++) step /= 2;
    const next = Math.max(0, tau2 + step);
    if (Math.abs(next - tau2) < 1e-5) return { tau2: next, iterations: it };
    tau2 = next;
  }
  throw new Error("The REML estimate of between-study variance did not converge. Try the DerSimonian-Laird model.");
}

/** Hedges' (method of moments, unweighted) estimator of tau2: metafor's starting value for REML. */
function hedges(y: number[], v: number[]): number {
  const k = y.length, mean = sum(y) / k;
  return Math.max(0, sum(y.map((x) => (x - mean) ** 2)) / (k - 1) - sum(v) / k);
}

export function metaAnalysis(effects: Effect[], model: Model, conf = 0.95): MetaFit {
  const k = effects.length;
  if (k < 2) throw new Error("A meta-analysis needs at least two studies.");
  const y = effects.map((e) => e.yi), v = effects.map((e) => e.vi);
  if (v.some((x) => !(x > 0) || !Number.isFinite(x)) || y.some((x) => !Number.isFinite(x))) throw new Error("Every study needs a finite effect and a sampling variance above zero.");
  const w0 = v.map((x) => 1 / x);
  const sw0 = sum(w0);
  const ee = sum(w0.map((w, i) => w * y[i])) / sw0;
  const Q = sum(w0.map((w, i) => w * (y[i] - ee) ** 2));
  const df = k - 1;

  let tau2 = 0, iterations: number | undefined;
  if (model === "DL") tau2 = Math.max(0, (Q - df) / (sw0 - sum(w0.map((w) => w * w)) / sw0));
  if (model === "REML") {
    ({ tau2, iterations } = reml(y, v, hedges(y, v)));
  }
  const w = v.map((x) => 1 / (x + tau2));
  const sw = sum(w);
  const est = sum(w.map((wi, i) => wi * y[i])) / sw;
  const se = Math.sqrt(1 / sw);
  const zc = zCrit(conf);
  const z = est / se;
  // Heterogeneity as metafor reports it: for a common-effect model I^2 = (Q - df) / Q; for random effects, tau^2 relative to tau^2 plus
  // the "typical" within-study variance s^2 = (k - 1) sum(w) / (sum(w)^2 - sum(w^2)).
  let I2: number, H2: number;
  if (model === "EE") {
    I2 = Q > 0 ? Math.max(0, (Q - df) / Q) * 100 : 0;
    H2 = df > 0 ? Q / df : 1;
  } else {
    const s2 = (df * sw0) / (sw0 * sw0 - sum(w0.map((x) => x * x)));
    I2 = (100 * tau2) / (tau2 + s2);
    H2 = (tau2 + s2) / s2;
  }
  const piHalf = zc * Math.sqrt(se * se + tau2);
  return {
    model, k, est, se, ciLo: est - zc * se, ciHi: est + zc * se, z, p: 2 * (1 - normCdf(Math.abs(z))),
    tau2, I2, H2, Q, df, Qp: df > 0 ? chi2Sf(Q, df) : 1,
    piLo: model === "EE" ? null : est - piHalf, piHi: model === "EE" ? null : est + piHalf,
    weights: w.map((x) => (100 * x) / sw), iterations,
  };
}
