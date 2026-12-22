// Multiple imputation runner (Data Studio follow-up, PR E): imputes, runs the chosen analysis on every completed dataset, pools the
// results with Rubin's rules and shows them beside the complete-case result, with how much the missing data weigh on each estimate.

import { normPpf } from "@/lib/stats/dist";
import { AnalysisError, fmt, levels, type TableCell } from "./common";
import { fitGlm } from "./glm";
import { imputeChained, rubin, type ImputeKind, type Pooled } from "./mice";
import { buildDesign, logistic, ols } from "./regression";
import { coxPH } from "./survival";
import { label, pct, s, type Ctx, type Out } from "./kit";
import { colIndex, isMissing, nRows, type Dataset } from "../types";

type Analysis = "linear_regression" | "logistic_regression" | "poisson" | "cox" | "mean" | "proportion";
type Fit = { names: string[]; est: number[]; variance: number[]; dfCom: number; n: number };

const KIND_TEXT: Record<ImputeKind, string> = { pmm: "predictive mean matching", logreg: "logistic regression", polyreg: "multinomial logistic regression" };
const ANALYSIS_TEXT: Record<Analysis, string> = { linear_regression: "linear regression", logistic_regression: "binary logistic regression", poisson: "Poisson regression", cox: "Cox proportional hazards regression", mean: "the mean", proportion: "the proportion" };

/** One analysis on one dataset, on its complete cases: the estimates on the scale they are pooled on, and their variances. */
function fitOnce(d: Dataset, a: Analysis, p: Ctx["p"], eventLevel: string | null): Fit {
  const outcome = s(p.outcome), preds = ((p.predictors as string[]) ?? []).map((name) => ({ name }));
  const yj = colIndex(d, outcome);
  if (a === "mean" || a === "proportion") {
    const v = d.variables[yj];
    const xs = d.columns[yj].filter((c) => !isMissing(v, c));
    const n = xs.length;
    if (n < 2) throw new AnalysisError(`${outcome} needs at least two values.`);
    if (a === "mean") {
      if (v.type !== "numeric") throw new AnalysisError(`${outcome} must be numeric for a mean.`);
      const x = xs as number[], m = x.reduce((t, y) => t + y, 0) / n, sd2 = x.reduce((t, y) => t + (y - m) ** 2, 0) / (n - 1);
      return { names: [`Mean of ${outcome}`], est: [m], variance: [sd2 / n], dfCom: n - 1, n };
    }
    const k = xs.filter((c) => String(c) === eventLevel).length, ph = Math.min(Math.max(k / n, 0.5 / n), 1 - 0.5 / n);
    return { names: [`Proportion ${outcome} = ${eventLevel}`], est: [Math.log(ph / (1 - ph))], variance: [1 / (n * ph * (1 - ph))], dfCom: Infinity, n };
  }
  if (!preds.length) throw new AnalysisError("Choose at least one predictor for the model.");
  if (a === "cox") {
    if (!p.time) throw new AnalysisError("Choose the follow-up time for a Cox model.");
    const des = buildDesign(d, null, preds, [], [], [s(p.time), outcome]);
    const tj = colIndex(d, s(p.time));
    const time = des.rows.map((i) => d.columns[tj][i] as number), event = des.rows.map((i) => d.columns[yj][i] as number);
    if (!event.every((e) => e === 0 || e === 1)) throw new AnalysisError(`${outcome} must be coded 1 = event and 0 = censored.`);
    const m = coxPH(time, event, des.X.map((r) => r.slice(1)));
    return { names: des.colNames.slice(1), est: m.coefs.map((c) => c.b), variance: m.coefs.map((c) => c.se ** 2), dfCom: Infinity, n: m.n };
  }
  const des = buildDesign(d, outcome, preds);
  if (a === "linear_regression") {
    const y = des.rows.map((i) => d.columns[yj][i] as number);
    const m = ols(des.X, y, { colNames: des.colNames });
    return { names: des.colNames, est: m.coefs.map((c) => c.b), variance: m.coefs.map((c) => c.se ** 2), dfCom: m.df, n: m.n };
  }
  if (a === "logistic_regression") {
    const y = des.rows.map((i) => (String(d.columns[yj][i]) === eventLevel ? 1 : 0));
    const m = logistic(des.X, y, { colNames: des.colNames });
    return { names: des.colNames, est: m.coefs.map((c) => c.b), variance: m.coefs.map((c) => c.se ** 2), dfCom: Infinity, n: m.n };
  }
  const y = des.rows.map((i) => d.columns[yj][i] as number);
  if (y.some((v) => v < 0 || !Number.isInteger(v))) throw new AnalysisError(`${outcome} must be a count (0, 1, 2, …) for Poisson regression.`);
  const m = fitGlm(des.X, y, { family: "poisson", colNames: des.colNames });
  return { names: des.colNames, est: m.coefs.map((c) => c.b), variance: m.coefs.map((c) => c.se ** 2), dfCom: Infinity, n: m.n };
}

export function runMultipleImputation(c: Ctx): Out {
  const { d, p, conf } = c;
  const a = (p.analysis as Analysis) ?? "linear_regression";
  const outcome = s(p.outcome);
  const preds = (p.predictors as string[]) ?? [];
  const model = [...new Set([outcome, ...(a === "cox" && p.time ? [s(p.time)] : []), ...(a === "mean" || a === "proportion" ? [] : preds)])];
  const aux = ((p.auxiliary as string[]) ?? []).filter((x) => !model.includes(x));
  const vars = [...model, ...aux];
  const m = Number(p.m ?? 20), iterations = Number(p.iterations ?? 10), seed = Number(p.seed ?? 20261124);
  const n = nRows(d);

  // The event level, fixed from the observed data so every completed dataset counts the same level.
  let eventLevel: string | null = null;
  if (a === "logistic_regression" || a === "proportion") {
    const yj = colIndex(d, outcome);
    const lv = levels(d, yj, Array.from({ length: n }, (_, i) => i).filter((i) => !isMissing(d.variables[yj], d.columns[yj][i])));
    if (a === "logistic_regression" && lv.length !== 2) throw new AnalysisError(`${outcome} must have exactly two values; it has ${lv.length}.`);
    eventLevel = (p.event as string) ?? lv[lv.length - 1];
  }

  const incomplete = Array.from({ length: n }, (_, i) => i).filter((i) => vars.some((name) => { const j = colIndex(d, name); return isMissing(d.variables[j], d.columns[j][i]); })).length;
  if (!incomplete) throw new AnalysisError("No value is missing in these variables, so there is nothing to impute. Run the analysis directly.");

  const imp = imputeChained(d, vars, { m, iterations, seed });
  const fits = imp.datasets.map((ds) => fitOnce(ds, a, p, eventLevel));
  const names = fits[0].names;
  if (fits.some((f) => f.names.join("|") !== names.join("|"))) throw new AnalysisError("The completed datasets gave models with different terms (a category is empty in some). Combine rare categories first.");
  const pooled: Pooled[] = names.map((_, k) => rubin(fits.map((f) => f.est[k]), fits.map((f) => f.variance[k]), fits[0].dfCom, conf));
  let cc: Fit | null = null;
  try { cc = fitOnce(d, a, p, eventLevel); } catch { cc = null; }

  const cl = Math.round(conf * 100);
  const z = normPpf(1 - (1 - conf) / 2);
  const ratio = a === "logistic_regression" ? "Odds ratio" : a === "poisson" ? "Rate ratio" : a === "cox" ? "Hazard ratio" : null;
  const back = (x: number) => (a === "proportion" ? 1 / (1 + Math.exp(-x)) : ratio ? Math.exp(x) : x);
  const showRow = (k: number) => !(ratio && a !== "cox" && k === 0); // intercepts of ratio models are not reported as ratios
  const rows: TableCell[][] = names.map((name, k) => {
    const q = pooled[k];
    const ccEst = cc && cc.names[k] === name ? back(cc.est[k]) : null;
    const ccLo = cc && cc.names[k] === name ? back(cc.est[k] - z * Math.sqrt(cc.variance[k])) : null;
    const ccHi = cc && cc.names[k] === name ? back(cc.est[k] + z * Math.sqrt(cc.variance[k])) : null;
    return showRow(k) ? [name, back(q.est), back(q.lo), back(q.hi), q.p, q.fmi, ccEst, ccLo, ccHi] : [name, q.est, q.lo, q.hi, q.p, q.fmi, cc?.est[k] ?? null, null, null];
  });
  const head = a === "proportion" ? "Proportion" : a === "mean" ? "Mean" : ratio ?? "B";
  c.tables.push({
    title: `Pooled ${ANALYSIS_TEXT[a]} (${m} imputations)`,
    columns: ["Term", head, `${cl}% CI lower`, `${cl}% CI upper`, "p", "Fraction of missing information", `Complete cases: ${head}`, "CI lower", "CI upper"],
    rows, kinds: ["text", "num", "num", "num", "p", "num", "num", "num", "num"],
    notes: [
      ratio && a !== "cox" ? "The intercept is shown on the log scale." : "",
      "The fraction of missing information says how much of each estimate's uncertainty comes from the missing values (0 = none).",
      cc ? `The complete-case columns use only the ${cc.n} rows with no missing value in the analysis variables.` : "The complete-case analysis could not be fitted.",
    ].filter(Boolean),
  });
  c.tables.push({
    title: "Imputation",
    columns: ["Variable", "Missing", "Missing (%)", "Filled by"],
    rows: vars.map((name) => [label(d, name), imp.missing[name], (100 * imp.missing[name]) / n, imp.methods[name] ? KIND_TEXT[imp.methods[name]] : aux.includes(name) ? "Not filled in the analysis: helper only" : "Complete"]),
    kinds: ["text", "int", "pct", "text"],
  });
  pooled.forEach((q, k) => { c.key[`${names[k]}_est`] = back(q.est); c.key[`${names[k]}_p`] = q.p; c.key[`${names[k]}_fmi`] = q.fmi; });
  c.key.imputations = m; c.key.incomplete_rows = incomplete;

  const pctInc = (100 * incomplete) / n;
  if (m < Math.ceil(pctInc)) c.warnings.push({ level: "warning", text: `${pct(incomplete / n)} of rows have a missing value; use at least ${Math.ceil(pctInc)} imputations so the pooled result is stable.` });
  if (imp.fallbacks.length) c.warnings.push({ level: "warning", text: `The imputation model for ${imp.fallbacks.join(", ")} could not be fitted (too few values, or a predictor separated the categories), so gaps there were filled from the observed distribution. Consider fewer helper variables.` });
  if (pooled.some((q) => q.fmi > 0.5)) c.warnings.push({ level: "warning", text: "At least one estimate has a fraction of missing information above 0.5: it depends heavily on the imputation model." });
  c.assumptions.push({ name: "Missing at random", detail: "Multiple imputation assumes values are missing at random given the variables used to fill them. It cannot fix data missing for reasons tied to the missing values themselves.", status: "check" });
  c.assumptions.push({ name: "Reproducibility", detail: `Random seed ${seed}, ${m} imputations, ${iterations} rounds each. The same settings give the same result.`, status: "info" });

  const filled = Object.entries(imp.methods);
  const methodsText = `Missing values (${fmt(pctInc, 1)}% of rows incomplete) were handled by multiple imputation by chained equations with ${m} imputations and ${iterations} iterations, using ${filled.length ? filled.map(([v, k]) => `${KIND_TEXT[k]} for ${v}`).join(", ") : "no imputation"}${aux.length ? `, with ${aux.join(", ")} as auxiliary variables` : ""}. ${ANALYSIS_TEXT[a].charAt(0).toUpperCase()}${ANALYSIS_TEXT[a].slice(1)} was fitted in each completed dataset and the estimates were pooled with Rubin's rules, using Barnard-Rubin degrees of freedom. A complete-case analysis is reported alongside (random seed ${seed}).`;
  return { title: `Multiple imputation: ${ANALYSIS_TEXT[a]} of ${outcome}`, methodsText, used: n, total: n };
}
