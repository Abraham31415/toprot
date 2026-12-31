// Sample size per objective (reorganisation plan, PR 10). Each specific objective gets its own calculation with a formula suggested from
// the objective, its research question, its outcome and its planned analysis, or is marked as needing none with a reason. The largest
// result sets the study's sample size, after study-wide adjustments for non-response, a design effect and a finite population, in that
// order. Calculations run in the browser with the same engine as the free Research tools (lib/stats/samplesize.ts). Stored in
// protocol_versions.objective_sample_sizes as { calcs: { [objective ref]: { method, inputs, reason, sources } }, adjust: { ... } }.

import {
  applyAdjustments, caseControl, ceil, cohort, diagnosticAccuracy, pairedMeans, singleMean, singleProportion, survivalEvents, twoMeans,
  twoProportions, type SizeResult,
} from "@/lib/stats/samplesize";
import { normPpf } from "@/lib/stats/dist";
import { isRef, type LinkableObjective, type PlannedAnalysis } from "./objective-links";

export type SizeMethod =
  | "single_proportion" | "single_mean" | "two_proportions" | "two_means" | "paired_means" | "odds_ratio" | "cohort_rr"
  | "correlation" | "diagnostic" | "survival";
/** The published study an input was taken from. It holds only while the input still has that value. */
export type InputSource = { value: number; shown: string; refId: string; label: string; detail: string };
export type ObjectiveCalc = { method: SizeMethod | "none"; inputs: Record<string, number>; reason?: string; sources?: Record<string, InputSource> };
export type StudyAdjust = { nonresponse: number; deff: number; population: number };
export type ObjectiveSizes = { calcs: Record<string, ObjectiveCalc>; adjust: StudyAdjust };

type Field = { id: string; label: string; def: number; min?: number; max?: number; step?: number; help?: string };
const CONF: Field = { id: "conf", label: "Confidence level", def: 0.95, min: 0.5, max: 0.999, step: 0.01 };
const POWER: Field = { id: "power", label: "Power", def: 0.8, min: 0.5, max: 0.99, step: 0.01 };
const RATIO: Field = { id: "ratio", label: "Group 2 per group 1", def: 1, min: 0.1, max: 10, step: 0.5 };

export const SIZE_METHODS: { id: SizeMethod; label: string; reference: string; fields: Field[] }[] = [
  { id: "single_proportion", label: "Single proportion (prevalence)", reference: "Cochran 1977", fields: [
    { id: "p", label: "Expected proportion", def: 0.5, min: 0.001, max: 0.999, step: 0.01, help: "From earlier studies; 0.5 if unknown gives the largest sample." },
    { id: "d", label: "Margin of error", def: 0.05, min: 0.001, max: 0.5, step: 0.01, help: "0.05 means plus or minus 5 percentage points." }, CONF] },
  { id: "single_mean", label: "Single mean", reference: "Cochran 1977", fields: [
    { id: "sd", label: "Standard deviation", def: 10, min: 0.0001, step: 0.1 },
    { id: "d", label: "Margin of error (same units)", def: 2, min: 0.0001, step: 0.1 }, CONF] },
  { id: "two_proportions", label: "Two proportions (comparing groups)", reference: "Fleiss et al. 2003", fields: [
    { id: "p1", label: "Proportion in group 1", def: 0.4, min: 0.001, max: 0.999, step: 0.01 },
    { id: "p2", label: "Proportion in group 2", def: 0.25, min: 0.001, max: 0.999, step: 0.01 }, CONF, POWER, RATIO] },
  { id: "two_means", label: "Two means (comparing groups)", reference: "Cohen 1988", fields: [
    { id: "delta", label: "Difference in means to detect", def: 5, step: 0.1 },
    { id: "sd", label: "Common standard deviation", def: 10, min: 0.0001, step: 0.1 }, CONF, POWER, RATIO] },
  { id: "paired_means", label: "Paired means (before and after)", reference: "Cohen 1988", fields: [
    { id: "delta", label: "Mean difference to detect", def: 3, step: 0.1 },
    { id: "sd", label: "SD of the paired differences", def: 8, min: 0.0001, step: 0.1 }, CONF, POWER] },
  { id: "odds_ratio", label: "Odds ratio (association)", reference: "Fleiss et al. 2003", fields: [
    { id: "p0", label: "Proportion exposed among those without the outcome", def: 0.3, min: 0.001, max: 0.999, step: 0.01 },
    { id: "or", label: "Odds ratio to detect", def: 2, min: 0.01, step: 0.1 }, CONF, POWER,
    { id: "ratio", label: "Without the outcome per with it", def: 1, min: 0.1, max: 10, step: 0.5 }] },
  { id: "cohort_rr", label: "Relative risk (cohort)", reference: "Fleiss et al. 2003", fields: [
    { id: "p0", label: "Risk in the unexposed", def: 0.1, min: 0.001, max: 0.999, step: 0.01 },
    { id: "rr", label: "Relative risk to detect", def: 2, min: 0.01, step: 0.1 }, CONF, POWER,
    { id: "ratio", label: "Unexposed per exposed", def: 1, min: 0.1, max: 10, step: 0.5 }] },
  { id: "correlation", label: "Correlation", reference: "Hulley et al. 2013", fields: [
    { id: "r", label: "Expected correlation", def: 0.3, min: -0.99, max: 0.99, step: 0.05 }, CONF, POWER] },
  { id: "diagnostic", label: "Sensitivity and specificity", reference: "Buderer 1996", fields: [
    { id: "se", label: "Expected sensitivity", def: 0.9, min: 0.01, max: 0.99, step: 0.01 },
    { id: "sp", label: "Expected specificity", def: 0.85, min: 0.01, max: 0.99, step: 0.01 },
    { id: "d", label: "Precision", def: 0.05, min: 0.005, max: 0.3, step: 0.005 },
    { id: "prev", label: "Prevalence of the condition", def: 0.2, min: 0.001, max: 0.999, step: 0.01 }, CONF] },
  { id: "survival", label: "Time to event (hazard ratio)", reference: "Schoenfeld 1983", fields: [
    { id: "hr", label: "Hazard ratio to detect", def: 0.6, min: 0.01, step: 0.05 },
    { id: "pe", label: "Probability of an event during follow-up", def: 0.5, min: 0.01, max: 1, step: 0.05 }, CONF, POWER, RATIO] },
];
const METHOD_BY_ID = new Map(SIZE_METHODS.map((m) => [m.id, m]));
export const methodLabel = (m: SizeMethod | "none") => (m === "none" ? "No calculation needed" : METHOD_BY_ID.get(m)?.label ?? m);

/** The inputs a method starts with. */
export const defaultInputs = (m: SizeMethod): Record<string, number> => Object.fromEntries((METHOD_BY_ID.get(m)?.fields ?? []).map((f) => [f.id, f.def]));

/** Fisher z: n = ((z(a/2) + z(b)) / (0.5 ln((1 + r) / (1 - r))))^2 + 3. */
function correlationN(r: number, conf: number, power: number): SizeResult {
  if (!(Math.abs(r) > 0 && Math.abs(r) < 1)) return { ok: false, error: "The expected correlation must be between -1 and 1, and not 0." };
  const za = normPpf(1 - (1 - conf) / 2), zb = normPpf(power);
  const c = 0.5 * Math.log((1 + r) / (1 - r));
  const n = ((za + zb) / c) ** 2 + 3;
  return { ok: true, steps: [`C = 0.5 x ln((1 + r) / (1 - r)) = ${c.toFixed(4)}`, `n = ((z(a/2) + z(b)) / C)^2 + 3 = ${n.toFixed(2)}`, `Round up: ${ceil(n)}`], values: { n: ceil(n) }, headline: { label: "Required sample size", value: ceil(n) } };
}

export type ObjectiveResult = { ok: true; n: number; steps: string[] } | { ok: false; error: string };

/** The participants one objective needs, before the study-wide adjustments. */
export function computeObjective(calc: ObjectiveCalc): ObjectiveResult | null {
  if (calc.method === "none") return null;
  const v = { ...defaultInputs(calc.method), ...calc.inputs };
  const conf = v.conf, power = v.power;
  let r: SizeResult;
  let pick: (x: Record<string, number>, headline: number) => number = (_x, h) => h;
  switch (calc.method) {
    case "single_proportion": r = singleProportion(v.p, v.d, conf); break;
    case "single_mean": r = singleMean(v.sd, v.d, conf); break;
    case "two_proportions": r = twoProportions(v.p1, v.p2, conf, power, v.ratio); break;
    case "two_means": r = twoMeans(v.delta, v.sd, conf, power, v.ratio); break;
    case "paired_means": r = pairedMeans(v.delta, v.sd, conf, power); break;
    case "odds_ratio": r = caseControl(v.p0, v.or, conf, power, v.ratio); break;
    case "cohort_rr": r = cohort(v.p0, v.rr, conf, power, v.ratio); break;
    case "correlation": r = correlationN(v.r, conf, power); break;
    case "diagnostic": r = diagnosticAccuracy(v.se, v.sp, v.d, v.prev, conf); break;
    case "survival": r = survivalEvents(v.hr, conf, power, v.ratio, v.pe); pick = (x) => x.total; break;
    default: return { ok: false, error: "Unknown formula." };
  }
  if (!r.ok) return { ok: false, error: r.error };
  const n = pick(r.values, r.headline.value);
  if (!Number.isFinite(n) || n <= 0) return { ok: false, error: "This calculation gave no usable number. Check the inputs." };
  return { ok: true, n, steps: r.steps };
}

/** The study-wide adjustments, applied once to the largest objective's result, with each step. */
export function adjustStudy(n: number, a: StudyAdjust): { n: number; steps: string[] } {
  const steps: string[] = [];
  const out = applyAdjustments(n, {
    designEffect: a.deff > 1 ? a.deff : undefined,
    population: a.population > 1 ? a.population : undefined,
    nonresponse: a.nonresponse > 0 && a.nonresponse < 1 ? a.nonresponse : undefined,
  }, steps);
  return { n: ceil(out), steps };
}

export const DEFAULT_ADJUST: StudyAdjust = { nonresponse: 0.1, deff: 1, population: 0 };
const METHOD_IDS = new Set<string>(SIZE_METHODS.map((m) => m.id));
const num = (x: unknown, lo: number, hi: number, fallback: number) => (typeof x === "number" && Number.isFinite(x) && x >= lo && x <= hi ? x : fallback);

/** The sources that still stand: known inputs whose value is the one the study gave. Typing another number drops its source. */
export function cleanSources(raw: unknown, inputs: Record<string, number>): Record<string, InputSource> {
  const out: Record<string, InputSource> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  const line = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
  for (const [field, s] of Object.entries(raw as Record<string, unknown>)) {
    const x = (s && typeof s === "object" ? s : {}) as Record<string, unknown>;
    if (inputs[field] === undefined || x.value !== inputs[field] || !isRef(x.refId) || !line(x.label, 120)) continue;
    out[field] = { value: inputs[field], shown: line(x.shown, 40), refId: x.refId as string, label: line(x.label, 120), detail: line(x.detail, 300) };
  }
  return out;
}

/** The stored value as clean data: known methods and inputs only, refs valid, reasons short. */
export function cleanObjectiveSizes(raw: unknown): ObjectiveSizes {
  const out: ObjectiveSizes = { calcs: {}, adjust: { ...DEFAULT_ADJUST } };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  const r = raw as Record<string, unknown>;
  const calcs = r.calcs && typeof r.calcs === "object" && !Array.isArray(r.calcs) ? (r.calcs as Record<string, unknown>) : {};
  for (const [ref, c] of Object.entries(calcs).slice(0, 50)) {
    if (!isRef(ref) || !c || typeof c !== "object") continue;
    const x = c as Record<string, unknown>;
    const method = x.method === "none" || METHOD_IDS.has(String(x.method)) ? (x.method as ObjectiveCalc["method"]) : null;
    if (!method) continue;
    const allowed = method === "none" ? [] : (METHOD_BY_ID.get(method)?.fields ?? []);
    const inputs: Record<string, number> = {};
    const given = x.inputs && typeof x.inputs === "object" ? (x.inputs as Record<string, unknown>) : {};
    for (const f of allowed) if (typeof given[f.id] === "number" && Number.isFinite(given[f.id])) inputs[f.id] = given[f.id] as number;
    const reason = typeof x.reason === "string" ? x.reason.replace(/\s+/g, " ").trim().slice(0, 300) : "";
    const sources = cleanSources(x.sources, inputs);
    out.calcs[ref] = { method, inputs, ...(method === "none" && reason ? { reason } : {}), ...(Object.keys(sources).length ? { sources } : {}) };
  }
  const a = r.adjust && typeof r.adjust === "object" ? (r.adjust as Record<string, unknown>) : {};
  out.adjust = {
    nonresponse: num(a.nonresponse, 0, 0.9, DEFAULT_ADJUST.nonresponse),
    deff: num(a.deff, 1, 20, DEFAULT_ADJUST.deff),
    population: Math.round(num(a.population, 0, 1e9, DEFAULT_ADJUST.population)),
  };
  return out;
}

/**
 * The objectives that get a calculation: every specific objective, or the general one when there is no specific objective. Each with
 * its number as the builder shows it.
 */
export function sizedObjectives<T extends LinkableObjective>(objectives: T[]): (T & { ref: string; label: string })[] {
  const filled = objectives.filter((o) => isRef(o.ref) && o.description.trim());
  const specific = filled.filter((o) => o.objective_type === "secondary");
  if (specific.length) return specific.map((o, i) => ({ ...o, ref: o.ref as string, label: `Specific objective ${i + 1}` }));
  return filled.filter((o) => o.objective_type === "primary").slice(0, 1).map((o) => ({ ...o, ref: o.ref as string, label: "General objective" }));
}

/** A formula suggested from the objective's words, its research question, its outcome and its planned analysis. */
export function suggestMethod(input: { objective: string; question?: string | null; analysis?: string; outcomeType?: string; design?: string }): SizeMethod | "none" {
  const a = (input.analysis ?? "").toLowerCase();
  const t = `${input.objective} ${input.question ?? ""}`.toLowerCase();
  const design = (input.design ?? "").toLowerCase();
  const continuous = input.outcomeType === "continuous";
  if (/sensitivity|specificity|diagnostic|accuracy|roc/.test(a + " " + t)) return "diagnostic";
  if (/cox|kaplan|log-rank|survival|time to|hazard/.test(a + " " + t)) return "survival";
  if (/correlat/.test(a + " " + t)) return "correlation";
  if (/thematic|qualitative|experience|perception|explore|lived/.test(a + " " + t)) return "none";
  if (/paired|before and after|pre-?post|change from baseline/.test(a + " " + t)) return "paired_means";
  if (/logistic|odds|poisson|associat|factor|determinant|predictor/.test(a + " " + t)) return /cohort/.test(design) ? "cohort_rr" : "odds_ratio";
  if (/relative risk|incidence|cohort/.test(t) && /cohort/.test(design)) return "cohort_rr";
  if (/compar|difference|versus|vs\.?|t-test|anova|mann-whitney|chi-square|fisher/.test(a + " " + t)) return continuous ? "two_means" : "two_proportions";
  if (/prevalence|proportion|magnitude|percentage|coverage|rate of/.test(t)) return "single_proportion";
  if (/mean|average|level|score/.test(t)) return continuous ? "single_mean" : "single_proportion";
  if (/describe|characteristic|socio-?demographic|profile/.test(t)) return "none";
  return "single_proportion";
}

/** Which formulas fit a planned analysis method, for the quality check; null when the method says nothing either way. */
export function methodsForAnalysis(method: string): SizeMethod[] | null {
  const m = method.toLowerCase();
  if (!m.trim()) return null;
  if (/sensitivity|specificity|roc|diagnostic/.test(m)) return ["diagnostic"];
  if (/cox|kaplan|log-rank|survival/.test(m)) return ["survival"];
  if (/correlat/.test(m)) return ["correlation"];
  if (/logistic|odds|poisson/.test(m)) return ["odds_ratio", "cohort_rr", "two_proportions"];
  if (/t-test|anova|mann-whitney|kruskal|linear regression/.test(m)) return ["two_means", "paired_means", "single_mean"];
  if (/chi-square|fisher/.test(m)) return ["two_proportions", "odds_ratio", "cohort_rr"];
  if (/descriptive/.test(m)) return ["single_proportion", "single_mean"];
  return null;
}

export type StudySizeSummary = {
  rows: { ref: string; label: string; description: string; calc: ObjectiveCalc | null; result: ObjectiveResult | null; largest: boolean }[];
  largest: { ref: string; label: string; n: number } | null;
  final: { n: number; steps: string[] } | null;
};

/** Every objective's calculation, the largest, and the study's sample size after adjustments. */
export function studySize(objectives: LinkableObjective[], data: ObjectiveSizes): StudySizeSummary {
  const objs = sizedObjectives(objectives);
  const rows = objs.map((o) => {
    const calc = data.calcs[o.ref] ?? null;
    return { ref: o.ref, label: o.label, description: o.description.trim(), calc, result: calc ? computeObjective(calc) : null, largest: false };
  });
  let largest: StudySizeSummary["largest"] = null;
  for (const r of rows) if (r.result?.ok && (!largest || r.result.n > largest.n)) largest = { ref: r.ref, label: r.label, n: r.result.n };
  for (const r of rows) r.largest = !!largest && r.ref === largest.ref;
  return { rows, largest, final: largest ? adjustStudy(largest.n, data.adjust) : null };
}

/** Quality check: objectives whose formula does not fit the planned analysis tied to them. */
export function formulaMismatches(objectives: LinkableObjective[], data: ObjectiveSizes, plan: PlannedAnalysis[]): { label: string; method: string; analysis: string }[] {
  const out: { label: string; method: string; analysis: string }[] = [];
  for (const o of sizedObjectives(objectives)) {
    const calc = data.calcs[o.ref];
    if (!calc || calc.method === "none") continue;
    for (const p of plan.filter((x) => x.objective_ref === o.ref && x.method.trim())) {
      const fits = methodsForAnalysis(p.method);
      if (fits && !fits.includes(calc.method)) { out.push({ label: o.label, method: methodLabel(calc.method), analysis: p.method.trim() }); break; }
    }
  }
  return out;
}

/** Splits a total across sites, equally or in proportion to each site's expected numbers, so the shares add up to the total exactly. */
export function splitTotal(total: number, weights: number[]): number[] {
  const w = weights.map((x) => (Number.isFinite(x) && x > 0 ? x : 0));
  const sum = w.reduce((a, b) => a + b, 0);
  const share = sum > 0 ? w.map((x) => x / sum) : w.map(() => 1 / Math.max(w.length, 1));
  const raw = share.map((s) => s * total);
  const out = raw.map(Math.floor);
  let left = total - out.reduce((a, b) => a + b, 0);
  // The largest remainders get the leftover participants.
  const order = raw.map((x, i) => [x - Math.floor(x), i] as const).sort((a, b) => b[0] - a[0]);
  for (let k = 0; left > 0 && order.length; k = (k + 1) % order.length, left--) out[order[k][1]]++;
  return out;
}

const pct = (x: number) => `${Math.round(x * 1000) / 10}%`;
/** One input in words, as the protocol document states it. */
function inputText(f: Field, v: number): string {
  if (f.id === "conf" || f.id === "power") return `${f.label.toLowerCase()} ${pct(v)}`;
  return `${f.label.toLowerCase()} ${Math.round(v * 10000) / 10000}`;
}

export type ObjectiveSizeText = {
  /** One line per objective: its calculation and result, or why it needs none. */
  lines: string[];
  /** Which objective sets the study's size and the size after adjustments; empty when no objective has a result yet. */
  summary: string;
  /** Where a published figure came from, one sentence each up to where its citation goes, with the reference to cite. */
  sources: { text: string; refId: string }[];
};

/** The calculations in words for the protocol document; null when no objective has a calculation yet. */
export function objectiveSizeText(objectives: LinkableObjective[], raw: unknown): ObjectiveSizeText | null {
  const data = cleanObjectiveSizes(raw);
  const s = studySize(objectives, data);
  const lines: string[] = [];
  const sources: ObjectiveSizeText["sources"] = [];
  for (const r of s.rows) {
    if (!r.calc) continue;
    const head = `${r.label} (${r.description.replace(/[.\s]+$/, "")})`;
    if (r.calc.method === "none") { lines.push(`${head}: no sample size calculation is needed${r.calc.reason ? `, because ${r.calc.reason.replace(/^because\s+/i, "").replace(/[.\s]+$/, "")}` : ""}.`); continue; }
    const m = METHOD_BY_ID.get(r.calc.method);
    if (!m || !r.result?.ok) continue;
    const v = { ...defaultInputs(r.calc.method), ...r.calc.inputs };
    lines.push(`${head}: ${m.label.toLowerCase()} formula (${m.reference}), with ${m.fields.map((f) => inputText(f, v[f.id])).join(", ")}, giving ${r.result.n.toLocaleString("en-GB")} participants.`);
    for (const f of m.fields) {
      const src = r.calc.sources?.[f.id];
      if (src) sources.push({ text: `For ${r.label.toLowerCase()}, the ${f.label.toLowerCase()} (${src.shown || src.value}) was taken from an earlier study${src.detail ? `: ${src.detail}` : ""} `, refId: src.refId });
    }
  }
  if (!lines.length) return null;
  let summary = "";
  if (s.largest && s.final) {
    const a = data.adjust, parts: string[] = [];
    if (a.deff > 1) parts.push(`a design effect of ${a.deff}`);
    if (a.population > 1) parts.push(`a finite population of ${a.population.toLocaleString("en-GB")}`);
    if (a.nonresponse > 0) parts.push(`${pct(a.nonresponse)} non-response`);
    summary = `${s.largest.label} needs the largest sample, ${s.largest.n.toLocaleString("en-GB")} participants, and sets the study's sample size`
      + (parts.length ? `. Allowing for ${parts.join(", ")}, the study will recruit ${s.final.n.toLocaleString("en-GB")} participants.` : ` of ${s.final.n.toLocaleString("en-GB")} participants.`);
  }
  return { lines, summary, sources };
}

/**
 * One phrase naming the calculation that set the study's size, for the generated documents that state a single method
 * ("calculated based on …"); null when no objective has a result.
 */
export function objectiveSizeMethodPhrase(objectives: LinkableObjective[], raw: unknown): string | null {
  const data = cleanObjectiveSizes(raw);
  const s = studySize(objectives, data);
  if (!s.largest) return null;
  const calc = data.calcs[s.largest.ref];
  const m = calc && calc.method !== "none" ? METHOD_BY_ID.get(calc.method) : undefined;
  if (!m) return null;
  const a = data.adjust, parts: string[] = [];
  if (a.deff > 1) parts.push(`a design effect of ${a.deff}`);
  if (a.population > 1) parts.push(`a finite population of ${a.population.toLocaleString("en-GB")}`);
  if (a.nonresponse > 0) parts.push(`${pct(a.nonresponse)} non-response`);
  const others = s.rows.filter((r) => r.result?.ok).length - 1;
  return `the ${m.label.toLowerCase()} formula (${m.reference}) for ${s.largest.label.toLowerCase()}`
    + (others > 0 ? `, the largest of ${others + 1} calculations, one per objective` : "")
    + (parts.length ? `, allowing for ${parts.join(", ")}` : "");
}
