// Runners for clustered data: GEE (linear, logistic, Poisson) and a linear mixed model with a random intercept. Typical use: both eyes
// of a patient, several visits of one child, or patients within clinics, where rows of one cluster are not independent.

import { chi2Sf, normCdf, normPpf } from "@/lib/stats/dist";
import { AnalysisError, excludedNote, fmt, levelLabel, levels } from "./common";
import { gee, lmmRandomIntercept, type CorStruct, type GeeFamily } from "./clustered";
import { buildDesign } from "./regression";
import { s, type Ctx, type Out } from "./kit";
import { colIndex, nRows } from "../types";

const FAMILY_TEXT: Record<GeeFamily, string> = { gaussian: "linear", binomial: "logistic", poisson: "Poisson (log link)" };

/** Rows complete on the cluster variable too, and the cluster value of each design row. */
function clusterOf(c: Ctx, rows: number[]): (string | number)[] {
  const j = colIndex(c.d, s(c.p.cluster));
  return rows.map((i) => c.d.columns[j][i] as string | number);
}

function sizeNotes(c: Ctx, clusters: number, _minSize: number, maxSize: number) {
  if (maxSize === 1) c.warnings.push({ level: "warning", text: `Every ${s(c.p.cluster)} has only one row, so there is nothing to cluster: the result is the same as ordinary regression. Check that the cluster variable is the patient (or other unit) that repeats.` });
  if (clusters < 40) c.warnings.push({ level: "warning", text: `Only ${clusters} clusters. Robust (sandwich) standard errors can be too small with fewer than about 40 clusters, so p-values may be too small.` });
}

export function runGee(c: Ctx): Out {
  const { d, p, conf } = c;
  const y = s(p.outcome), clusterVar = s(p.cluster);
  const family = ((p.family as string) ?? "gaussian") as GeeFamily;
  const corstr = ((p.corstr as string) ?? "exchangeable") as CorStruct;
  const preds = (p.predictors as string[]) ?? [];
  if (preds.includes(clusterVar)) throw new AnalysisError(`"${clusterVar}" is the cluster variable, so it cannot also be a predictor.`);
  const des = buildDesign(d, y, preds.map((name) => ({ name })), [], [], [clusterVar]);
  if (!des.rows.length) throw new AnalysisError("No rows are complete on the outcome, predictors and cluster variable.");
  const yj = colIndex(d, y);
  let yv: number[], event: string | null = null;
  if (family === "binomial") {
    const lv = levels(d, yj, des.rows);
    if (lv.length !== 2) throw new AnalysisError(`${y} must have exactly two values among the complete rows for a logistic model; it has ${lv.length}.`);
    event = (p.event as string) ?? lv[1];
    yv = des.rows.map((i) => (String(d.columns[yj][i]) === event ? 1 : 0));
  } else {
    if (d.variables[yj].type !== "numeric") throw new AnalysisError(`${y} must be numeric for a ${FAMILY_TEXT[family]} model.`);
    yv = des.rows.map((i) => d.columns[yj][i] as number);
    if (family === "poisson" && yv.some((v) => v < 0 || !Number.isInteger(v))) throw new AnalysisError(`${y} must be a count (whole numbers, 0 or more) for a Poisson model.`);
  }
  const fit = gee(des.X, yv, clusterOf(c, des.rows), { family, corstr });
  const z = normPpf(1 - (1 - conf) / 2), cl = Math.round(conf * 100);
  const ratio = family === "binomial" ? "Odds ratio" : family === "poisson" ? "Rate ratio" : null;
  const coefs = des.colNames.map((name, j) => {
    const b = fit.beta[j], se = Math.sqrt(fit.covRobust[j][j]), naive = Math.sqrt(fit.covNaive[j][j]), st = b / se;
    return { name, b, se, naive, z: st, p: 2 * (1 - normCdf(Math.abs(st))), lo: b - z * se, hi: b + z * se };
  });
  c.tables.push({
    title: `GEE ${FAMILY_TEXT[family]} model: ${y}`,
    columns: ["Term", "B", "Robust SE", "z", "p", ...(ratio ? [ratio] : []), `${cl}% CI lower`, `${cl}% CI upper`, "Model-based SE"],
    rows: coefs.map((k, j) => [k.name, k.b, k.se, k.z, k.p, ...(ratio ? [j === 0 ? null : Math.exp(k.b)] : []), ratio ? (j === 0 ? null : Math.exp(k.lo)) : k.lo, ratio ? (j === 0 ? null : Math.exp(k.hi)) : k.hi, k.naive]),
    kinds: ["text", "num", "num", "num", "p", ...(ratio ? ["num" as const] : []), "num", "num", "num"],
    notes: [
      `Standard errors, tests and ${cl}% CIs are robust (sandwich), so they stay valid if the working correlation is wrong.${ratio ? ` CIs are for the ${ratio.toLowerCase()}.` : ""}`,
      ...(event !== null ? [`Modelled event: ${y} = ${levelLabel(d.variables[yj], event)}.`] : []),
      ...des.references.map((r) => `${r.variable}: reference category is "${r.reference}".`),
    ],
  });
  c.tables.push({
    title: "Clusters and working correlation",
    columns: ["Rows", "Clusters", "Rows per cluster (min)", "Mean", "Max", "Working correlation", "Within-cluster correlation", "Scale", "Iterations"],
    rows: [[fit.n, fit.clusters, fit.minSize, fit.meanSize, fit.maxSize, corstr === "exchangeable" ? "Exchangeable" : "Independence", corstr === "exchangeable" ? fit.alpha : null, fit.scale, fit.iterations]],
    kinds: ["int", "int", "int", "num", "int", "text", "num", "num", "int"],
    notes: [`Clusters are the values of ${clusterVar}. ${corstr === "exchangeable" ? "The exchangeable structure gives every pair of rows in a cluster the same correlation (for two eyes, the correlation between a patient's eyes)." : "Independence: the model is fitted as if rows were independent, and the robust standard errors then allow for the clustering."}`],
  });
  if (!fit.converged) c.warnings.push({ level: "warning", text: "The estimates did not fully converge. Check for a predictor that separates the outcome, or simplify the model." });
  sizeNotes(c, fit.clusters, fit.minSize, fit.maxSize);
  c.assumptions.push({ name: "Independent clusters", detail: `Rows can be correlated within a ${clusterVar}, but different ${clusterVar} values must be independent.`, status: "check" });
  c.assumptions.push({ name: "Missing data", detail: "GEE uses complete rows and assumes data are missing completely at random (or at random given the predictors).", status: "check" });
  if (coefs.length > 1) c.charts.push({ kind: "forest", title: ratio ? `${ratio}s (robust ${cl}% CI)` : `Coefficients (robust ${cl}% CI)`, rows: coefs.slice(1).map((k) => (ratio ? { label: k.name, est: Math.exp(k.b), lo: Math.exp(k.lo), hi: Math.exp(k.hi) } : { label: k.name, est: k.b, lo: k.lo, hi: k.hi })), ref: ratio ? 1 : 0, log: !!ratio, xLabel: ratio ? `${ratio} (log scale)` : "Coefficient" });
  coefs.slice(1).forEach((k) => { c.key[`b_${k.name}`] = k.b; c.key[`p_${k.name}`] = k.p; if (ratio) c.key[`ratio_${k.name}`] = Math.exp(k.b); });
  Object.assign(c.key, { n: fit.n, clusters: fit.clusters, working_correlation: fit.alpha });
  c.warnings.push(...excludedNote(nRows(d), fit.n, [y, clusterVar, ...preds]));
  return {
    title: `GEE (${FAMILY_TEXT[family]}): ${y}`,
    methodsText: `Because rows were clustered within ${clusterVar} (${fit.clusters} clusters, ${fit.n} rows), ${y} was analysed with generalized estimating equations (${FAMILY_TEXT[family]} model${preds.length ? ` with ${preds.join(", ")}` : ""}) with ${corstr === "exchangeable" ? "an exchangeable" : "an independence"} working correlation and robust (sandwich) standard errors.${ratio ? ` Results are ${ratio.toLowerCase()}s with ${cl}% confidence intervals.` : ""}`,
    used: fit.n, total: nRows(d),
  };
}

export function runMixedLinear(c: Ctx): Out {
  const { d, p, conf } = c;
  const y = s(p.outcome), clusterVar = s(p.cluster);
  const preds = (p.predictors as string[]) ?? [];
  if (preds.includes(clusterVar)) throw new AnalysisError(`"${clusterVar}" is the cluster variable, so it cannot also be a predictor.`);
  const yj = colIndex(d, y);
  if (d.variables[yj].type !== "numeric") throw new AnalysisError(`${y} must be numeric for a linear mixed model.`);
  const des = buildDesign(d, y, preds.map((name) => ({ name })), [], [], [clusterVar]);
  const yv = des.rows.map((i) => d.columns[yj][i] as number);
  const fit = lmmRandomIntercept(des.X, yv, clusterOf(c, des.rows));
  const z = normPpf(1 - (1 - conf) / 2), cl = Math.round(conf * 100);
  const coefs = des.colNames.map((name, j) => { const b = fit.beta[j], se = Math.sqrt(fit.cov[j][j]), st = b / se; return { name, b, se, z: st, p: 2 * (1 - normCdf(Math.abs(st))), lo: b - z * se, hi: b + z * se }; });
  c.tables.push({ title: `Fixed effects: ${y}`, columns: ["Term", "B", "SE", "z", "p", `${cl}% CI lower`, `${cl}% CI upper`], rows: coefs.map((k) => [k.name, k.b, k.se, k.z, k.p, k.lo, k.hi]), kinds: ["text", "num", "num", "num", "p", "num", "num"],
    notes: ["Wald z tests, as statsmodels MixedLM reports. lme4 with lmerTest gives t tests with Satterthwaite degrees of freedom, which are close when there are many clusters.", ...des.references.map((r) => `${r.variable}: reference category is "${r.reference}".`)] });
  const lr = Math.max(0, 2 * (fit.reml - fit.remlNoRandom));
  c.tables.push({ title: "Random intercept", columns: ["Clusters", "Rows", `Variance between ${clusterVar}`, "Residual variance", "ICC", "LR test of the random intercept", "p"],
    rows: [[fit.clusters, fit.n, fit.tau2, fit.sigma2, fit.icc, lr, lr > 0 ? 0.5 * chi2Sf(lr, 1) : 1]], kinds: ["int", "int", "num", "num", "num", "num", "p"],
    notes: ["Variances are REML estimates. The ICC is the share of the variance that lies between clusters (for two eyes, how alike a patient's eyes are).", "The likelihood-ratio test compares the REML fit with and without the random intercept; its p-value is halved because the variance cannot be negative."] });
  const sizes = new Map<string, number>();
  for (const k of clusterOf(c, des.rows)) sizes.set(String(k), (sizes.get(String(k)) ?? 0) + 1);
  sizeNotes(c, fit.clusters, Math.min(...sizes.values()), Math.max(...sizes.values()));
  if (fit.tau2 === 0) c.warnings.push({ level: "note", text: `The variance between ${clusterVar} values is estimated as zero, so the fixed effects equal ordinary regression.` });
  c.assumptions.push({ name: "Normal residuals and random effects", detail: "Residuals and cluster effects should be roughly normal with constant variance; inspect the residual plot.", status: "check" });
  c.assumptions.push({ name: "Independent clusters", detail: `Rows can be correlated within a ${clusterVar}, but different ${clusterVar} values must be independent.`, status: "check" });
  c.charts.push({ kind: "scatter", title: "Residuals against fitted values", xLabel: "Fitted (including the cluster effect)", yLabel: "Residual", points: fit.fitted.slice(0, 5000).map((f, i) => [f, yv[i] - f] as [number, number]), refY: 0 });
  if (coefs.length > 1) c.charts.push({ kind: "forest", title: `Fixed effects (${cl}% CI)`, rows: coefs.slice(1).map((k) => ({ label: k.name, est: k.b, lo: k.lo, hi: k.hi })), ref: 0, log: false, xLabel: "Coefficient" });
  coefs.slice(1).forEach((k) => { c.key[`b_${k.name}`] = k.b; c.key[`p_${k.name}`] = k.p; });
  Object.assign(c.key, { n: fit.n, clusters: fit.clusters, icc: fit.icc, tau2: fit.tau2, sigma2: fit.sigma2 });
  c.warnings.push(...excludedNote(nRows(d), fit.n, [y, clusterVar, ...preds]));
  return {
    title: `Linear mixed model: ${y}`,
    methodsText: `${y} was analysed with a linear mixed model${preds.length ? ` with ${preds.join(", ")} as fixed effects` : ""} and a random intercept for ${clusterVar} (${fit.clusters} clusters, ${fit.n} rows), fitted by restricted maximum likelihood (REML). The intraclass correlation was ${fmt(fit.icc, 2)}.`,
    used: fit.n, total: nRows(d),
  };
}
