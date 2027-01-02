// Factors associated with a yes/no outcome: the numbers behind the combined table. Each factor on its own first (counts, crude odds ratio,
// test), then the chosen factors together in one logistic model. A factor that cannot be estimated says why and never stops the others.

import { chi2Sf, normCdf, zCrit } from "@/lib/stats/dist";
import { yesNoOf } from "../prepare/columns";
import { isMissing, type Dataset, type Variable } from "../types";
import { AnalysisError, completeRows, levelLabel, levels } from "./common";
import { pearsonChi2 } from "./categorical";
import { summarize } from "./describe";
import { fisherTwoColumns } from "./fisher";
import { buildDesign, hosmerLemeshow, logistic, rocAuc, vif, waldF } from "./regression";

export type Ratio = { or: number; lo: number; hi: number; p: number };
/** An estimate, the reference category, or the reason there is no estimate. */
export type Estimate = Ratio | "reference" | { why: string };
export type FactorLevel = { value: string; label: string; yes: number; no: number; crude: Estimate; adjusted: Estimate | null };
export type Factor = {
  name: string; label: string; kind: "category" | "number";
  /** People with both the outcome and this factor recorded, used for the crude estimate. */
  n: number; missing: number;
  levels: FactorLevel[]; reference?: string;
  /** For a number: how it is spread among those with and without the outcome. */
  spread?: { yes: ReturnType<typeof summarize>; no: ReturnType<typeof summarize> };
  crude: Estimate; adjusted: Estimate | null;
  test: { name: string; stat: number | null; df: number | null; p: number } | null;
  adjustedP: number | null;
  /** Why the whole factor cannot be used, when it cannot. */
  problem?: string;
};
export type Model = {
  n: number; events: number; coefficients: number; lr: number; lrDf: number; lrP: number; nagelkerke: number;
  auc: number; hosmer: { chi2: number; df: number; p: number }; maxVif: number;
  /** People left out because everyone, or no one, in their category has the outcome. */
  setAside: { factor: string; level: string; n: number; all: boolean }[];
};
export type FactorsResult = { event: string; eventLabel: string; otherLabel: string; yes: number; no: number; factors: Factor[]; model: Model | null; modelProblem: string | null };

export const isRatio = (e: Estimate | null): e is Ratio => !!e && typeof e === "object" && "or" in e;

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

const wald = (b: number, se: number, z: number): Ratio => ({ or: Math.exp(b), lo: Math.exp(b - z * se), hi: Math.exp(b + z * se), p: Math.min(1, 2 * (1 - normCdf(Math.abs(b / se)))) });
const allOrNone = (yes: number, label: string) => `${yes ? "everyone" : "no one"} in "${label}" has the outcome`;

export function analyseFactors(d: Dataset, o: {
  outcome: string; event?: string; factors: string[]; adjusted: string[]; categorical?: string[]; references?: Record<string, string>; sameRows?: boolean; conf: number;
}): FactorsResult {
  const yj = colOf(d, o.outcome), yv = d.variables[yj], z = zCrit(o.conf), forced = new Set(o.categorical ?? []);
  const withOutcome = completeRows(d, [o.outcome]);
  const ly = levels(d, yj, withOutcome);
  if (ly.length !== 2) throw new AnalysisError(`${o.outcome} must have exactly two values; it has ${ly.length}.`);
  const event = o.event ?? defaultEvent(yv, ly), other = ly.find((l) => l !== event)!;
  const isYes = (i: number) => String(d.columns[yj][i]) === event;
  // "The same people": everyone with complete data for the adjusted model, or for every factor when nothing is adjusted.
  const base = o.sameRows ? completeRows(d, [o.outcome, ...(o.adjusted.length ? o.adjusted : o.factors)]) : withOutcome;
  const split = (rows: number[]) => { const yes = rows.filter(isYes).length; return { yes, no: rows.length - yes }; };
  const all = split(base);
  if (!all.yes || !all.no) throw new AnalysisError("The outcome has only one value among the people used, so there is nothing to compare.");

  const kind = new Map(o.factors.map((f) => [f, asCategory(d, f, withOutcome, forced)]));
  const factors: Factor[] = o.factors.map((name) => {
    const j = colOf(d, name), v = d.variables[j];
    const rows = base.filter((i) => !isMissing(v, d.columns[j][i]));
    const f: Factor = { name, label: v.label?.trim() || name, kind: kind.get(name) ? "category" : "number", n: rows.length, missing: base.length - rows.length, levels: [], crude: { why: "" }, adjusted: null, test: null, adjustedP: null };
    const fail = (problem: string): Factor => ({ ...f, problem, crude: { why: problem } });
    const s = split(rows);
    if (!rows.length) return fail("there are no values");
    if (f.kind === "number") {
      const x = (yes: boolean) => rows.filter((i) => isYes(i) === yes).map((i) => d.columns[j][i] as number);
      f.spread = { yes: summarize(x(true)), no: summarize(x(false)) };
      if (!s.yes || !s.no) return fail("everyone with a value has the same outcome");
      try {
        const m = logistic(rows.map((i) => [1, d.columns[j][i] as number]), rows.map((i) => (isYes(i) ? 1 : 0)), { conf: o.conf }), c = m.coefs[1];
        f.crude = wald(c.b, c.se, z);
        f.test = { name: "Wald test (logistic regression)", stat: c.stat ** 2, df: 1, p: c.p };
      } catch (e) { if (!(e instanceof AnalysisError)) throw e; return fail("its values separate those with and without the outcome completely"); }
      return f;
    }
    const lv = levels(d, j, rows);
    if (lv.length > 50) return fail(`it has ${lv.length} different values; group them first`);
    const count = new Map(lv.map((l) => [l, { yes: 0, no: 0 }]));
    for (const i of rows) count.get(String(d.columns[j][i]))![isYes(i) ? "yes" : "no"]++;
    const chosen = o.references?.[name], ref = chosen !== undefined && lv.includes(chosen) ? chosen : lv[0];
    f.reference = ref;
    const r = count.get(ref)!, refWhy = !r.yes || !r.no ? `${allOrNone(r.yes, levelLabel(v, ref))}, and it is the reference category` : null;
    f.levels = lv.map((value) => {
      const c = count.get(value)!, label = levelLabel(v, value);
      const crude: Estimate = value === ref ? "reference" : refWhy ? { why: refWhy } : !c.yes || !c.no ? { why: allOrNone(c.yes, label) }
        : wald(Math.log((c.yes * r.no) / (c.no * r.yes)), Math.sqrt(1 / c.yes + 1 / c.no + 1 / r.yes + 1 / r.no), z);
      return { value, label, yes: c.yes, no: c.no, crude, adjusted: null };
    });
    if (lv.length < 2) return { ...fail("everyone is in the same category"), levels: f.levels, reference: ref };
    if (!s.yes || !s.no) return { ...fail("everyone with a value has the same outcome"), levels: f.levels, reference: ref };
    f.crude = "reference";
    const t = f.levels.map((l) => [l.yes, l.no] as [number, number]), chi = pearsonChi2(t);
    const small = chi.cellsBelow5 / (2 * lv.length) > 0.2 || chi.minExpected < 1;
    const exact = small ? fisherTwoColumns(t) : null;
    f.test = exact !== null ? { name: "Fisher's exact test", stat: null, df: null, p: exact } : { name: small ? "Chi-square test (small expected counts)" : "Chi-square test", stat: chi.chi2, df: chi.df, p: chi.p };
    return f;
  });

  const out: FactorsResult = { event, eventLabel: levelLabel(yv, event), otherLabel: levelLabel(yv, other), ...all, factors, model: null, modelProblem: null };
  if (o.adjusted.length) adjust(d, out, { outcome: o.outcome, names: o.factors.filter((f) => o.adjusted.includes(f)), isYes, conf: o.conf });
  return out;
}

/** Fits the chosen factors together and writes the adjusted estimates into the factors. */
function adjust(d: Dataset, out: FactorsResult, o: { outcome: string; names: string[]; isYes: (i: number) => boolean; conf: number }): void {
  const z = zCrit(o.conf), by = new Map(out.factors.map((f) => [f.name, f]));
  const lost = new Map<string, string>(), lostLevel = new Map<string, string>(), setAside: Model["setAside"] = [];
  let names = o.names.filter((n) => { const f = by.get(n)!; if (f.problem) lost.set(n, f.problem); return !f.problem; });
  let rows = completeRows(d, [o.outcome, ...names]);
  // A category where everyone, or no one, has the outcome has no finite odds ratio. Its people say nothing about the other factors, so
  // they are set aside and the rest is fitted without them, as Stata does. Repeated, because leaving people out can empty another cell.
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
        if (yes && yes < here.length) continue;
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

  const keep = [o.outcome, ...names].map((n) => colOf(d, n));
  const sub: Dataset = { variables: keep.map((j) => d.variables[j]), columns: keep.map((j) => rows.map((i) => d.columns[j][i])) };
  const y = rows.map((i) => (o.isYes(i) ? 1 : 0));
  const fit = (use: string[]) => {
    const des = buildDesign(sub, null, use.map((n) => ({ name: n, categorical: by.get(n)!.kind === "category", reference: by.get(n)!.reference })));
    return { des, m: logistic(des.X, y, { conf: o.conf, colNames: des.colNames }) };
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
    const est = (col: number) => wald(m.beta[col], Math.sqrt(m.cov[col][col]), z);
    if (f.kind === "number") { const e = est(term.columns[0]); f.adjusted = e; f.adjustedP = e.p; continue; }
    const shown = levels(d, colOf(d, n), rows).filter((l) => l !== f.reference);
    f.adjusted = "reference";
    f.levels = f.levels.map((l) => {
      const k = shown.indexOf(l.value);
      return { ...l, adjusted: l.value === f.reference ? "reference" : k >= 0 ? est(term.columns[k]) : { why: lostLevel.get(`${n}\u0000${l.value}`) ?? `no one in "${l.label}" has complete data for the adjusted model` } };
    });
    const w = waldF(m.beta, m.cov, term.columns, 1);
    f.adjustedP = Number.isFinite(w.f) ? chi2Sf(w.f * w.df1, w.df1) : null;
  }
  const v = des.colNames.length > 2 ? vif(des.X).filter(Number.isFinite) : [1];
  const hl = hosmerLemeshow(m.fitted, y);
  out.model = { n: m.n, events: m.events, coefficients: m.p - 1, lr: m.lr, lrDf: m.lrDf, lrP: m.lrP, nagelkerke: m.nagelkerke, auc: rocAuc(m.fitted, y).auc, hosmer: { chi2: hl.chi2, df: hl.df, p: hl.p }, maxVif: Math.max(1, ...v), setAside };
}
