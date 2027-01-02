// Factors associated with an outcome: the numbers behind the combined tables. Each factor on its own first (counts or means, crude
// estimate, test), then the chosen factors together in one model. A factor that cannot be estimated says why and never stops the others.
// Four kinds of outcome, one layout: odds ratios (logistic) or prevalence ratios (Poisson with robust errors) for a yes/no outcome,
// differences in means (linear regression) for a measurement, and hazard ratios (Cox) for time to an event.

import { chi2Sf, normCdf, zCrit } from "@/lib/stats/dist";
import { yesNoOf } from "../prepare/columns";
import { isMissing, type Dataset, type Variable } from "../types";
import { AnalysisError, completeRows, levelLabel, levels } from "./common";
import { pearsonChi2 } from "./categorical";
import { summarize } from "./describe";
import { fisherTwoColumns } from "./fisher";
import { fitGlm } from "./glm";
import type { Mat } from "./linalg";
import { breuschPagan, buildDesign, hosmerLemeshow, logistic, ols, rocAuc, vif, waldF } from "./regression";
import { coxPH, coxZph, logRank } from "./survival";

/** or: odds ratio; pr: prevalence (risk) ratio; beta: difference in means; hr: hazard ratio. */
export type Measure = "or" | "pr" | "beta" | "hr";

/** est is exp(coefficient) for a ratio and the coefficient itself for a difference in means. */
export type Ratio = { est: number; lo: number; hi: number; p: number };
/** An estimate, the reference category, or the reason there is no estimate. */
export type Estimate = Ratio | "reference" | { why: string };
type Spread = ReturnType<typeof summarize>;
/** yes and no: with and without the outcome (for a measurement, yes counts everyone and no is 0); y: the measurement's spread. */
export type FactorLevel = { value: string; label: string; yes: number; no: number; y?: Spread; crude: Estimate; adjusted: Estimate | null };
export type Factor = {
  name: string; label: string; kind: "category" | "number";
  /** People with both the outcome and this factor recorded, used for the crude estimate. */
  n: number; missing: number;
  levels: FactorLevel[]; reference?: string;
  /** For a number: how it is spread among those with and without the outcome (for a measurement, among everyone, in yes). */
  spread?: { yes: Spread; no: Spread };
  crude: Estimate; adjusted: Estimate | null;
  test: { name: string; stat: number | null; df: number | null; p: number } | null;
  adjustedP: number | null;
  /** Why the whole factor cannot be used, when it cannot. */
  problem?: string;
  /** Categories left out of the crude model because no one in them has the outcome (prevalence and hazard ratios). */
  crudeSetAside?: { level: string; n: number }[];
};
export type Model = {
  n: number; events: number; coefficients: number; maxVif: number;
  /** Likelihood-ratio test against the empty model (odds and hazard ratios). */
  lr?: number; lrDf?: number; lrP?: number;
  nagelkerke?: number; auc?: number; hosmer?: { chi2: number; df: number; p: number };
  /** Linear: fit and the Breusch-Pagan test of constant variance. */
  r2?: number; adjR2?: number; f?: number; fDf?: [number, number]; fP?: number; breuschPagan?: { stat: number; df: number; p: number };
  /** Cox: Harrell's C and the global proportional hazards test, with the term that departs most. */
  cIndex?: number; ph?: { chi2: number; df: number; p: number; worst: { label: string; p: number } | null };
  aic?: number;
  /** People left out because everyone, or no one, in their category has the outcome. */
  setAside: { factor: string; level: string; n: number; all: boolean }[];
};
export type FactorsResult = {
  measure: Measure; event: string; eventLabel: string; otherLabel: string;
  /** With and without the outcome; for a measurement, yes is everyone and no is 0. */
  yes: number; no: number; y?: Spread;
  factors: Factor[]; model: Model | null; modelProblem: string | null;
};

export const isRatio = (e: Estimate | null): e is Ratio => !!e && typeof e === "object" && "est" in e;

/** The answer counted as the event when none is chosen: the one that says yes, or failing that the second. */
export function defaultEvent(v: Variable, lv: string[]): string {
  const yn = yesNoOf(v, lv.map((value) => ({ value })));
  return yn?.yes.length === 1 ? yn.yes[0] : lv[lv.length - 1];
}

const colOf = (d: Dataset, name: string) => d.variables.findIndex((v) => v.name === name);

/** Text, nominal and ordinal variables and anything with only two values are compared as categories; other numbers per unit. */
export function asCategory(d: Dataset, name: string, rows: number[], forced: Set<string>): boolean {
  const v = d.variables[colOf(d, name)];
  return forced.has(name) || v.type !== "numeric" || v.measure !== "scale" || levels(d, colOf(d, name), rows).length <= 2;
}

const wald = (b: number, se: number, z: number): Ratio => ({ est: Math.exp(b), lo: Math.exp(b - z * se), hi: Math.exp(b + z * se), p: Math.min(1, 2 * (1 - normCdf(Math.abs(b / se)))) });
const allOrNone = (yes: number, label: string) => `${yes ? "everyone" : "no one"} in "${label}" has the outcome`;

/** One model of the chosen kind on design columns (the first is the intercept), with coefficients lined up with those columns. */
type Fit = { beta: number[]; cov: Mat; est: (col: number) => Ratio; n: number; dfResid: number; raw: unknown };
function fitModel(measure: Measure, X: Mat, y: number[], time: number[], conf: number, colNames?: string[]): Fit {
  const z = zCrit(conf);
  if (measure === "or" || measure === "pr") {
    const m = measure === "or" ? logistic(X, y, { conf, colNames }) : fitGlm(X, y, { family: "poisson", robust: true, conf, colNames });
    return { beta: m.beta, cov: m.cov, est: (c) => wald(m.beta[c], Math.sqrt(m.cov[c][c]), z), n: m.n, dfResid: Infinity, raw: m };
  }
  if (measure === "beta") {
    const m = ols(X, y, { conf, colNames });
    return { beta: m.beta, cov: m.cov, est: (c) => ({ est: m.coefs[c].b, lo: m.coefs[c].lo, hi: m.coefs[c].hi, p: m.coefs[c].p }), n: m.n, dfResid: m.df, raw: m };
  }
  // Cox has no intercept: the first column is dropped and a zero put back, so column numbers stay those of the design.
  const m = coxPH(time, y, X.map((r) => r.slice(1)), conf), k = X[0].length;
  const cov: Mat = Array.from({ length: k }, (_, a) => Array.from({ length: k }, (_, b) => (a && b ? m.cov[a - 1][b - 1] : 0)));
  return { beta: [0, ...m.coefs.map((c) => c.b)], cov, est: (c) => { const e = m.coefs[c - 1]; return { est: e.hr, lo: e.lo, hi: e.hi, p: e.p }; }, n: m.n, dfResid: Infinity, raw: m };
}

/** The p-value of a term with several columns: Wald chi-square for the ratio models, F for linear regression. */
function jointP(f: Fit, cols: number[]): number | null {
  const lin = Number.isFinite(f.dfResid), w = waldF(f.beta, f.cov, cols, lin ? f.dfResid : 1);
  if (!Number.isFinite(w.f)) return null;
  return lin ? w.p : chi2Sf(w.f * w.df1, w.df1);
}

const MODEL_NAME: Record<Measure, string> = { or: "logistic", pr: "Poisson", beta: "linear", hr: "Cox" };

export function analyseFactors(d: Dataset, o: {
  outcome: string; event?: string; time?: string; measure?: Measure; factors: string[]; adjusted: string[]; categorical?: string[]; references?: Record<string, string>; sameRows?: boolean; conf: number;
}): FactorsResult {
  const measure = o.measure ?? "or", binary = measure !== "beta";
  const yj = colOf(d, o.outcome), yv = d.variables[yj], z = zCrit(o.conf), forced = new Set(o.categorical ?? []);
  const tj = o.time ? colOf(d, o.time) : -1;
  if (measure === "hr" && tj < 0) throw new AnalysisError("Choose the follow-up time.");
  const need = [o.outcome, ...(measure === "hr" ? [o.time!] : [])];
  const withOutcome = completeRows(d, need);
  if (measure === "hr" && withOutcome.some((i) => !((d.columns[tj][i] as number) >= 0))) throw new AnalysisError(`${o.time} has negative follow-up times; check them first.`);
  let event = "", other = "";
  if (binary) {
    const ly = levels(d, yj, withOutcome);
    if (ly.length !== 2) throw new AnalysisError(`${o.outcome} must have exactly two values; it has ${ly.length}.`);
    event = o.event ?? defaultEvent(yv, ly); other = ly.find((l) => l !== event)!;
  } else if (yv.type !== "numeric") throw new AnalysisError(`${o.outcome} must be a number.`);
  const isYes = (i: number) => (binary ? String(d.columns[yj][i]) === event : true);
  const yOf = (i: number) => (binary ? (isYes(i) ? 1 : 0) : (d.columns[yj][i] as number));
  const tOf = (i: number) => (tj >= 0 ? (d.columns[tj][i] as number) : 0);
  // "The same people": everyone with complete data for the adjusted model, or for every factor when nothing is adjusted.
  const base = o.sameRows ? completeRows(d, [...need, ...(o.adjusted.length ? o.adjusted : o.factors)]) : withOutcome;
  const split = (rows: number[]) => { const yes = rows.filter(isYes).length; return { yes, no: rows.length - yes }; };
  const all = split(base);
  if ((measure === "or" || measure === "pr") && (!all.yes || !all.no)) throw new AnalysisError("The outcome has only one value among the people used, so there is nothing to compare.");
  if (measure === "hr" && !all.yes) throw new AnalysisError("No one has the event, so there is nothing to compare.");
  const yAll = binary ? undefined : summarize(base.map(yOf));
  if (yAll && !(yAll.sd > 0)) throw new AnalysisError(`${o.outcome} has the same value for everyone used, so there is nothing to compare.`);
  /** A category whose ratio has no finite value: everyone or no one with the outcome for odds; no one for prevalence and hazards. */
  const empty = (yes: number, n: number) => (measure === "or" ? !yes || yes === n : measure === "beta" ? false : !yes);
  const flat = measure === "hr" ? "no one with a value has the event" : measure === "beta" ? "the outcome has the same value for everyone with a value" : "everyone with a value has the same outcome";

  const kind = new Map(o.factors.map((f) => [f, asCategory(d, f, withOutcome, forced)]));
  const factors: Factor[] = o.factors.map((name) => {
    const j = colOf(d, name), v = d.variables[j];
    const rows = base.filter((i) => !isMissing(v, d.columns[j][i]));
    const f: Factor = { name, label: v.label?.trim() || name, kind: kind.get(name) ? "category" : "number", n: rows.length, missing: base.length - rows.length, levels: [], crude: { why: "" }, adjusted: null, test: null, adjustedP: null };
    const fail = (problem: string): Factor => ({ ...f, problem, crude: { why: problem } });
    const s = split(rows);
    if (!rows.length) return fail("there are no values");
    const noContrast = measure === "beta" ? !(summarize(rows.map(yOf)).sd > 0) : measure === "hr" ? !s.yes : !s.yes || !s.no;
    if (f.kind === "number") {
      const x = (yes: boolean) => rows.filter((i) => isYes(i) === yes).map((i) => d.columns[j][i] as number);
      f.spread = binary ? { yes: summarize(x(true)), no: summarize(x(false)) } : { yes: summarize(rows.map((i) => d.columns[j][i] as number)), no: summarize([]) };
      if (noContrast) return fail(flat);
      try {
        const m = fitModel(measure, rows.map((i) => [1, d.columns[j][i] as number]), rows.map(yOf), rows.map(tOf), o.conf);
        f.crude = m.est(1);
        const stat = m.beta[1] / Math.sqrt(m.cov[1][1]);
        f.test = measure === "beta" ? { name: "t-test (linear regression)", stat, df: m.dfResid, p: f.crude.p } : { name: `Wald test (${MODEL_NAME[measure]} regression)`, stat: stat ** 2, df: 1, p: f.crude.p };
      } catch (err) { if (!(err instanceof AnalysisError)) throw err; return fail(measure === "beta" ? err.message : "its values separate those with and without the outcome completely"); }
      return f;
    }
    const lv = levels(d, j, rows);
    if (lv.length > 50) return fail(`it has ${lv.length} different values; group them first`);
    const count = new Map(lv.map((l) => [l, { yes: 0, no: 0, ys: [] as number[] }]));
    for (const i of rows) { const c = count.get(String(d.columns[j][i]))!; c[isYes(i) ? "yes" : "no"]++; if (!binary) c.ys.push(yOf(i)); }
    const chosen = o.references?.[name], ref = chosen !== undefined && lv.includes(chosen) ? chosen : lv[0];
    f.reference = ref;
    const r = count.get(ref)!;
    const refWhy = empty(r.yes, r.yes + r.no) ? `${allOrNone(r.yes, levelLabel(v, ref))}, and it is the reference category` : null;
    const whyOf = (value: string) => { const c = count.get(value)!; return refWhy ?? (empty(c.yes, c.yes + c.no) ? allOrNone(c.yes, levelLabel(v, value)) : null); };
    f.levels = lv.map((value) => {
      const c = count.get(value)!, label = levelLabel(v, value), why = value === ref ? null : whyOf(value);
      // The odds ratio of a category against the reference comes from its own 2x2 table, which is what logistic regression gives.
      const crude: Estimate = value === ref ? "reference" : why ? { why } : measure === "or"
        ? wald(Math.log((c.yes * r.no) / (c.no * r.yes)), Math.sqrt(1 / c.yes + 1 / c.no + 1 / r.yes + 1 / r.no), z) : { why: "it could not be estimated" };
      return { value, label, yes: c.yes, no: c.no, ...(binary ? {} : { y: summarize(c.ys) }), crude, adjusted: null };
    });
    if (lv.length < 2) return { ...fail("everyone is in the same category"), levels: f.levels, reference: ref };
    if (noContrast) return { ...fail(flat), levels: f.levels, reference: ref };
    f.crude = "reference";
    // The other measures come from a model with this factor alone, on the categories that can be estimated.
    if (measure !== "or" && !refWhy) {
      const kept = lv.filter((l) => l === ref || !whyOf(l)), others = kept.filter((l) => l !== ref);
      const gone = lv.filter((l) => !kept.includes(l));
      if (gone.length) f.crudeSetAside = gone.map((l) => ({ level: levelLabel(v, l), n: count.get(l)!.yes + count.get(l)!.no }));
      if (others.length) {
        const use = rows.filter((i) => kept.includes(String(d.columns[j][i])));
        try {
          const m = fitModel(measure, use.map((i) => [1, ...others.map((l) => (String(d.columns[j][i]) === l ? 1 : 0))]), use.map(yOf), use.map(tOf), o.conf);
          f.levels = f.levels.map((l) => { const k = others.indexOf(l.value); return k >= 0 ? { ...l, crude: m.est(k + 1) } : l; });
        } catch (err) { if (!(err instanceof AnalysisError)) throw err; return { ...fail(err.message.replace(/\.$/, "").replace(/^./, (c) => c.toLowerCase())), levels: f.levels, reference: ref }; }
      }
    }
    if (measure === "beta") {
      const m = ols(rows.map((i) => [1, ...lv.filter((l) => l !== ref).map((l) => (String(d.columns[j][i]) === l ? 1 : 0))]), rows.map(yOf), { conf: o.conf });
      f.test = lv.length === 2 ? { name: "t-test (equal variances)", stat: m.coefs[1].stat, df: m.df, p: m.coefs[1].p } : { name: "One-way ANOVA", stat: m.f, df: m.dfModel, p: m.fP };
    } else if (measure === "hr") {
      try {
        const t = logRank(rows.map(tOf), rows.map(yOf), rows.map((i) => lv.indexOf(String(d.columns[j][i]))));
        f.test = { name: "Log-rank test", stat: t.chi2, df: t.df, p: t.p };
      } catch (err) { if (!(err instanceof AnalysisError)) throw err; }
    } else {
      const t = f.levels.map((l) => [l.yes, l.no] as [number, number]), chi = pearsonChi2(t);
      const small = chi.cellsBelow5 / (2 * lv.length) > 0.2 || chi.minExpected < 1;
      const exact = small ? fisherTwoColumns(t) : null;
      f.test = exact !== null ? { name: "Fisher's exact test", stat: null, df: null, p: exact } : { name: small ? "Chi-square test (small expected counts)" : "Chi-square test", stat: chi.chi2, df: chi.df, p: chi.p };
    }
    return f;
  });

  const label = (l: string) => (binary ? levelLabel(yv, l) : "");
  const out: FactorsResult = { measure, event, eventLabel: label(event), otherLabel: label(other), ...all, ...(yAll ? { y: yAll } : {}), factors, model: null, modelProblem: null };
  if (o.adjusted.length) adjust(d, out, { need, names: o.factors.filter((f) => o.adjusted.includes(f)), isYes, yOf, tOf, empty, conf: o.conf });
  return out;
}

/** Fits the chosen factors together and writes the adjusted estimates into the factors. */
function adjust(d: Dataset, out: FactorsResult, o: { need: string[]; names: string[]; isYes: (i: number) => boolean; yOf: (i: number) => number; tOf: (i: number) => number; empty: (yes: number, n: number) => boolean; conf: number }): void {
  const measure = out.measure, by = new Map(out.factors.map((f) => [f.name, f]));
  const lost = new Map<string, string>(), lostLevel = new Map<string, string>(), setAside: Model["setAside"] = [];
  let names = o.names.filter((n) => { const f = by.get(n)!; if (f.problem) lost.set(n, f.problem); return !f.problem; });
  let rows = completeRows(d, [...o.need, ...names]);
  // A category with no finite ratio (everyone or no one with the outcome for odds ratios; no one for prevalence and hazard ratios) says
  // nothing about the other factors, so its people are set aside and the rest is fitted without them, as Stata does. Repeated, because
  // leaving people out can empty another cell.
  for (let again = true; again;) {
    again = false;
    for (const n of names) {
      const f = by.get(n)!, j = colOf(d, n), v = d.variables[j];
      if (f.kind === "number") {
        if (levels(d, j, rows).length < 2) { lost.set(n, "it has only one value among the people in the adjusted model"); names = names.filter((x) => x !== n); again = true; }
        continue;
      }
      for (const l of levels(d, j, rows)) {
        const here = rows.filter((i) => String(d.columns[j][i]) === l), yes = here.filter(o.isYes).length;
        if (!o.empty(yes, here.length)) continue;
        setAside.push({ factor: f.label, level: levelLabel(v, l), n: here.length, all: yes > 0 });
        const why = `${allOrNone(yes, levelLabel(v, l))} among the people in the adjusted model`;
        lostLevel.set(`${n}\u0000${l}`, why);
        if (l === f.reference) lost.set(n, `${why}, and it is the reference category`);
        rows = rows.filter((i) => String(d.columns[j][i]) !== l);
        again = true;
      }
      if (levels(d, j, rows).length < 2) { if (!lost.has(n)) lost.set(n, "only one category is left among the people in the adjusted model"); names = names.filter((x) => x !== n); again = true; }
    }
  }
  for (const n of names) {
    const f = by.get(n)!;
    if (f.kind === "category" && !lost.has(n) && !levels(d, colOf(d, n), rows).includes(f.reference!)) lost.set(n, "no one in the reference category has complete data for the adjusted model");
  }
  const spell = (why: string) => { for (const n of o.names) { const f = by.get(n)!; f.adjusted = { why: lost.get(n) ?? why }; f.levels = f.levels.map((l) => ({ ...l, adjusted: l.value === f.reference ? "reference" : { why: lost.get(n) ?? why } })); } };
  if (!names.length || !rows.length) { out.modelProblem = "No factor could be used in the adjusted model."; spell("it could not be used in the adjusted model"); return; }

  const keep = [...o.need, ...names].map((n) => colOf(d, n));
  const sub: Dataset = { variables: keep.map((j) => d.variables[j]), columns: keep.map((j) => rows.map((i) => d.columns[j][i])) };
  const y = rows.map(o.yOf), time = rows.map(o.tOf);
  const fit = (use: string[]) => {
    const des = buildDesign(sub, null, use.map((n) => ({ name: n, categorical: by.get(n)!.kind === "category", reference: by.get(n)!.reference })));
    return { des, m: fitModel(measure, des.X, y, time, o.conf, des.colNames) };
  };
  let got: ReturnType<typeof fit>;
  try { got = fit(names); } catch (e) {
    if (!(e instanceof AnalysisError)) throw e;
    // Name the factor that stops the model, when leaving out one alone is enough.
    const culprits = names.length > 1 && names.length <= 30 ? names.filter((n) => { try { fit(names.filter((x) => x !== n)); return true; } catch { return false; } }) : [];
    out.modelProblem = `The adjusted model could not be fitted. ${culprits.length ? `It can be fitted without ${culprits.map((n) => by.get(n)!.label).join(", or without ")}.` : e.message}`;
    spell("the adjusted model could not be fitted");
    return;
  }
  const { des, m } = got;
  for (const n of o.names) {
    const f = by.get(n)!, gone = lost.get(n);
    const term = des.terms.find((t) => t.variable === n);
    if (gone || !term) { f.adjusted = { why: gone ?? "it could not be used in the adjusted model" }; f.levels = f.levels.map((l) => ({ ...l, adjusted: l.value === f.reference ? "reference" : f.adjusted })); continue; }
    if (f.kind === "number") { const e = m.est(term.columns[0]); f.adjusted = e; f.adjustedP = e.p; continue; }
    const shown = levels(d, colOf(d, n), rows).filter((l) => l !== f.reference);
    f.adjusted = "reference";
    f.levels = f.levels.map((l) => {
      const k = shown.indexOf(l.value);
      return { ...l, adjusted: l.value === f.reference ? "reference" : k >= 0 ? m.est(term.columns[k]) : { why: lostLevel.get(`${n}\u0000${l.value}`) ?? `no one in "${l.label}" has complete data for the adjusted model` } };
    });
    f.adjustedP = jointP(m, term.columns);
  }
  const v = des.colNames.length > 2 ? vif(des.X).filter(Number.isFinite) : [1];
  const model: Model = { n: m.n, events: measure === "beta" ? m.n : rows.filter(o.isYes).length, coefficients: des.colNames.length - 1, maxVif: Math.max(1, ...v), setAside };
  if (measure === "or") {
    const r = m.raw as ReturnType<typeof logistic>, hl = hosmerLemeshow(r.fitted, y);
    Object.assign(model, { lr: r.lr, lrDf: r.lrDf, lrP: r.lrP, nagelkerke: r.nagelkerke, auc: rocAuc(r.fitted, y).auc, hosmer: { chi2: hl.chi2, df: hl.df, p: hl.p } });
  } else if (measure === "pr") {
    model.aic = (m.raw as ReturnType<typeof fitGlm>).aic;
  } else if (measure === "beta") {
    const r = m.raw as ReturnType<typeof ols>, bp = breuschPagan(des.X, r.resid);
    Object.assign(model, { r2: r.r2, adjR2: r.adjR2, f: r.f, fDf: [r.dfModel, r.df], fP: r.fP, breuschPagan: { stat: bp.lm, df: bp.df, p: bp.p } });
  } else {
    const r = m.raw as ReturnType<typeof coxPH>, X = des.X.map((row) => row.slice(1));
    const terms = des.terms.filter((t) => t.columns[0] !== 0).map((t) => ({ label: by.get(t.variable ?? "")?.label ?? t.label, columns: t.columns.map((c) => c - 1) }));
    let ph: Model["ph"];
    try {
      const zp = coxZph(time, y, X, r.coefs.map((c) => c.b), r.cov, terms);
      const worst = zp.rows.filter((t) => Number.isFinite(t.p)).reduce<{ label: string; p: number } | null>((a, b) => (!a || b.p < a.p ? { label: b.label, p: b.p } : a), null);
      if (Number.isFinite(zp.global.p)) ph = { chi2: zp.global.chisq, df: zp.global.df, p: zp.global.p, worst };
    } catch (e) { if (!(e instanceof AnalysisError)) throw e; }
    Object.assign(model, { lr: r.lr, lrDf: r.lrDf, lrP: r.lrP, cIndex: r.cIndex, ...(ph ? { ph } : {}) });
  }
  out.model = model;
}
