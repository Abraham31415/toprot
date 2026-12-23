// Models for clustered data, such as two eyes of one patient or several visits of one child (review item: two-eye studies).
//
// gee(): generalized estimating equations (Liang and Zeger 1986) for linear, logistic and Poisson models, with an independence or
// exchangeable working correlation and robust (sandwich) standard errors. The estimating equations, the moment estimators of the
// scale and the exchangeable correlation and the sandwich follow statsmodels' GEE, so results match it.
//
// lmmRandomIntercept(): a linear mixed model with a random intercept per cluster, fitted by REML (as lme4 and statsmodels MixedLM),
// by profiling the variance ratio and solving the GLS equations in closed form, which is exact for this model.

import { AnalysisError } from "./common";
import { symInverse, type Mat } from "./linalg";

export type GeeFamily = "gaussian" | "binomial" | "poisson";
export type CorStruct = "independence" | "exchangeable";

type Link = { mu: (eta: number) => number; dmu: (eta: number) => number; v: (mu: number) => number };
const LINKS: Record<GeeFamily, Link> = {
  gaussian: { mu: (e) => e, dmu: () => 1, v: () => 1 },
  binomial: { mu: (e) => 1 / (1 + Math.exp(-e)), dmu: (e) => { const m = 1 / (1 + Math.exp(-e)); return m * (1 - m); }, v: (m) => m * (1 - m) },
  poisson: { mu: (e) => Math.exp(e), dmu: (e) => Math.exp(e), v: (m) => m },
};

/** Row indices grouped by cluster, in order of first appearance. */
export function clusterGroups(cluster: (string | number)[]): number[][] {
  const at = new Map<string, number[]>();
  cluster.forEach((c, i) => { const k = String(c); const g = at.get(k); if (g) g.push(i); else at.set(k, [i]); });
  return [...at.values()];
}

/** Inverse of an exchangeable correlation matrix of size n with correlation a, applied as a function. */
function exchInv(n: number, a: number) {
  const f = 1 / (1 - a), g = a / (1 + (n - 1) * a);
  return (v: number[]) => { const s = v.reduce((x, y) => x + y, 0); return v.map((x) => f * (x - g * s)); };
}

export type GeeFit = {
  beta: number[]; covRobust: Mat; covNaive: Mat; scale: number; alpha: number; iterations: number; converged: boolean;
  n: number; clusters: number; minSize: number; maxSize: number; meanSize: number; fitted: number[];
};

export function gee(X: Mat, y: number[], cluster: (string | number)[], opts: { family: GeeFamily; corstr: CorStruct; maxIter?: number; tol?: number }): GeeFit {
  const n = X.length, p = X[0]?.length ?? 0;
  if (n <= p) throw new AnalysisError(`The model has ${p} coefficients but only ${n} complete rows.`);
  const L = LINKS[opts.family];
  const groups = clusterGroups(cluster);
  if (groups.length < 2) throw new AnalysisError("GEE needs at least two clusters.");
  // Start from the independence fit (Fisher scoring, the GLM estimate).
  let beta = new Array(p).fill(0);
  if (opts.family === "binomial") { const m = y.reduce((s, v) => s + v, 0) / n; beta[0] = Math.log(Math.max(m, 1e-6) / Math.max(1 - m, 1e-6)); }
  if (opts.family === "poisson") beta[0] = Math.log(Math.max(y.reduce((s, v) => s + v, 0) / n, 1e-6));
  let alpha = 0, scale = 1, converged = false, it = 0;
  const maxIter = opts.maxIter ?? 60, tol = opts.tol ?? 1e-8;
  const etaOf = (b: number[]) => X.map((r) => r.reduce((s, x, j) => s + x * b[j], 0));

  const estimateDeps = (b: number[]) => {
    const eta = etaOf(b);
    let ssr = 0, pairSum = 0, nPairs = 0;
    for (const g of groups) {
      const r = g.map((i) => { const m = L.mu(eta[i]); return (y[i] - m) / Math.sqrt(L.v(m)); });
      const s = r.reduce((a, v) => a + v, 0), q = r.reduce((a, v) => a + v * v, 0);
      ssr += q; pairSum += (s * s - q) / 2; nPairs += (g.length * (g.length - 1)) / 2;
    }
    const sc = ssr / (n - p);
    const a = opts.corstr === "exchangeable" && nPairs > p ? pairSum / sc / (nPairs - p) : 0;
    return { scale: sc, alpha: Math.max(Math.min(a, 0.999), -0.999 / Math.max(...groups.map((g) => g.length - 1), 1)) };
  };

  const pieces = (b: number[], a: number) => {
    const eta = etaOf(b);
    const bread: Mat = Array.from({ length: p }, () => new Array(p).fill(0));
    const score = new Array(p).fill(0);
    const contrib: number[][] = [];
    for (const g of groups) {
      const m = g.map((i) => L.mu(eta[i]));
      const sd = m.map((mm) => Math.sqrt(L.v(mm)));
      const D = g.map((i, k) => X[i].map((x) => x * L.dmu(eta[i]) / sd[k])); // A^{-1/2} D
      const r = g.map((i, k) => (y[i] - m[k]) / sd[k]);
      const inv = opts.corstr === "exchangeable" && g.length > 1 ? exchInv(g.length, a) : (v: number[]) => v;
      const Rr = inv(r);
      const RD = Array.from({ length: p }, (_, j) => inv(D.map((row) => row[j]))); // columns of R^{-1} D
      const u = new Array(p).fill(0);
      for (let j = 0; j < p; j++) {
        for (let k = 0; k < g.length; k++) u[j] += D[k][j] * Rr[k];
        for (let l = j; l < p; l++) { let s = 0; for (let k = 0; k < g.length; k++) s += D[k][j] * RD[l][k]; bread[j][l] += s; if (l !== j) bread[l][j] += s; }
      }
      for (let j = 0; j < p; j++) score[j] += u[j];
      contrib.push(u);
    }
    return { bread, score, contrib };
  };

  for (it = 1; it <= maxIter; it++) {
    const { bread, score } = pieces(beta, alpha);
    const inv = symInverse(bread);
    if (inv.aliased.length) throw new AnalysisError("The model cannot be estimated: some predictors are exact combinations of others.");
    const step = inv.inv.map((row) => row.reduce((s, v, j) => s + v * score[j], 0));
    beta = beta.map((b, j) => b + step[j]);
    const dep = estimateDeps(beta);
    const change = Math.max(...step.map(Math.abs));
    alpha = dep.alpha; scale = dep.scale;
    if (!beta.every(Number.isFinite)) throw new AnalysisError("The model did not converge: estimates grew without bound (often a predictor that separates the outcome perfectly).");
    if (change < tol) { converged = true; break; }
  }
  const { bread, contrib } = pieces(beta, alpha);
  const Binv = symInverse(bread).inv;
  const meat: Mat = Array.from({ length: p }, () => new Array(p).fill(0));
  for (const u of contrib) for (let j = 0; j < p; j++) for (let l = 0; l < p; l++) meat[j][l] += u[j] * u[l];
  const covRobust = Binv.map((row) => Array.from({ length: p }, (_, l) => row.reduce((s, v, k) => s + v * meat[k].reduce((t, w, m) => t + w * Binv[m][l], 0), 0)));
  const sc = opts.family === "gaussian" ? scale : 1;
  const covNaive = Binv.map((row) => row.map((v) => v * sc));
  const sizes = groups.map((g) => g.length);
  const eta = etaOf(beta);
  return { beta, covRobust, covNaive, scale: sc, alpha: opts.corstr === "exchangeable" ? alpha : 0, iterations: it, converged, n, clusters: groups.length, minSize: Math.min(...sizes), maxSize: Math.max(...sizes), meanSize: n / groups.length, fitted: eta.map(L.mu) };
}

export type LmmFit = {
  beta: number[]; cov: Mat; sigma2: number; tau2: number; icc: number; reml: number; remlNoRandom: number;
  n: number; clusters: number; fitted: number[]; blups: Map<string, number>;
};

function logDetSym(A: Mat): number {
  // Cholesky; the matrix is positive definite here.
  const n = A.length, L: Mat = Array.from({ length: n }, () => new Array(n).fill(0));
  let ld = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
    let s = A[i][j];
    for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
    if (i === j) { if (s <= 0) return Infinity; L[i][i] = Math.sqrt(s); ld += 2 * Math.log(L[i][i]); } else L[i][j] = s / L[j][j];
  }
  return ld;
}

/**
 * REML fit of y = X b + u_cluster + e with u ~ N(0, tau2) and e ~ N(0, sigma2). For a variance ratio lam = tau2 / sigma2, each cluster's
 * V_i = I + lam J has the closed-form inverse I - lam / (1 + n_i lam) J, so the profiled REML criterion is cheap to evaluate; lam is
 * found by golden-section search on log(lam), and the boundary lam = 0 is checked.
 */
export function lmmRandomIntercept(X: Mat, y: number[], cluster: (string | number)[]): LmmFit {
  const n = X.length, p = X[0]?.length ?? 0;
  const groups = clusterGroups(cluster);
  if (groups.length < 3) throw new AnalysisError("A mixed model needs at least three clusters.");
  if (n <= p + 1) throw new AnalysisError(`The model has ${p} coefficients but only ${n} complete rows.`);
  const fit = (lam: number) => {
    const XtVX: Mat = Array.from({ length: p }, () => new Array(p).fill(0));
    const XtVy = new Array(p).fill(0);
    let logDetV = 0;
    for (const g of groups) {
      const c = lam / (1 + g.length * lam);
      logDetV += Math.log(1 + g.length * lam);
      const sx = new Array(p).fill(0); let sy = 0;
      for (const i of g) { for (let j = 0; j < p; j++) sx[j] += X[i][j]; sy += y[i]; }
      for (const i of g) for (let j = 0; j < p; j++) { XtVy[j] += X[i][j] * y[i]; for (let l = 0; l < p; l++) XtVX[j][l] += X[i][j] * X[i][l]; }
      for (let j = 0; j < p; j++) { XtVy[j] -= c * sx[j] * sy; for (let l = 0; l < p; l++) XtVX[j][l] -= c * sx[j] * sx[l]; }
    }
    const inv = symInverse(XtVX);
    if (inv.aliased.length) throw new AnalysisError("The model cannot be estimated: some predictors are exact combinations of others.");
    const beta = inv.inv.map((row) => row.reduce((s, v, j) => s + v * XtVy[j], 0));
    let rss = 0;
    for (const g of groups) {
      const c = lam / (1 + g.length * lam);
      const r = g.map((i) => y[i] - X[i].reduce((s, x, j) => s + x * beta[j], 0));
      const sr = r.reduce((s, v) => s + v, 0);
      rss += r.reduce((s, v) => s + v * v, 0) - c * sr * sr;
    }
    const sigma2 = rss / (n - p);
    const reml = -0.5 * ((n - p) * Math.log(2 * Math.PI * sigma2) + logDetV + logDetSym(XtVX) + (n - p));
    return { beta, XtVXinv: inv.inv, sigma2, reml };
  };
  // Golden-section search on t = log(lam).
  const f = (t: number) => fit(Math.exp(t)).reml;
  let a = -15, b = 8;
  const gr = (Math.sqrt(5) - 1) / 2;
  let c1 = b - gr * (b - a), c2 = a + gr * (b - a), f1 = f(c1), f2 = f(c2);
  for (let k = 0; k < 200 && b - a > 1e-10; k++) {
    if (f1 > f2) { b = c2; c2 = c1; f2 = f1; c1 = b - gr * (b - a); f1 = f(c1); }
    else { a = c1; c1 = c2; f1 = f2; c2 = a + gr * (b - a); f2 = f(c2); }
  }
  const zero = fit(0);
  let lam = Math.exp((a + b) / 2);
  let best = fit(lam);
  if (zero.reml >= best.reml) { lam = 0; best = zero; }
  const tau2 = lam * best.sigma2;
  const blups = new Map<string, number>();
  const fitted = new Array<number>(n);
  for (const g of groups) {
    const r = g.map((i) => y[i] - X[i].reduce((s, x, j) => s + x * best.beta[j], 0));
    const u = (lam / (1 + g.length * lam)) * r.reduce((s, v) => s + v, 0);
    blups.set(String(cluster[g[0]]), u);
    g.forEach((i, k) => { fitted[i] = y[i] - r[k] + u; });
  }
  return { beta: best.beta, cov: best.XtVXinv.map((row) => row.map((v) => v * best.sigma2)), sigma2: best.sigma2, tau2, icc: tau2 / (tau2 + best.sigma2), reml: best.reml, remlNoRandom: zero.reml, n, clusters: groups.length, fitted, blups };
}
