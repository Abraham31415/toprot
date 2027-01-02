// "Analyse with AI": the plan AI returns, and what makes it safe to show. AI never computes a result. It names a Data Studio method and
// columns for each objective, with a one-line reason; each proposal is turned into that method's settings and checked by the same
// validateParams every run uses, so a column that is not there, or has the wrong kind of values, is refused with the reason. The numbers
// come only from running the checked settings in ToProt's engine. Pure, for tests.

import { z } from "zod";
import { DEFAULT_CUTOFF, FACTOR_MEASURE, PER_COEFFICIENT, isFactorTable, modelRoom, roomLine, ruleOf } from "../engine/adjust";
import { ChartItemSchema, chartLabel, readChart } from "../chart-ai";
import type { ChartSpec } from "../chart-builder";
import { canUseMethod } from "../entitlements";
import { validateParams } from "../engine/params";
import { METHOD_BY_ID } from "../engine/registry";
import type { PlannedItem } from "../planned";
import { plannedParams } from "../prepare/ready";
import { DataError, type Dataset } from "../types";

/** The methods a proposal may use: the ones a thesis's results chapter is built from, each filled from the same few fields below. */
export const PLAN_METHODS = [
  "table1", "describe", "frequencies", "findings_table", "crosstab", "ttest_ind", "anova_oneway", "mannwhitney", "kruskal", "correlation",
  "associated_factors", "prevalence_ratios", "factors_continuous", "hazard_ratios", "kaplan_meier", "cox", "diagnostic_compare", "linear_regression", "logistic_regression",
] as const;
export type PlanMethod = (typeof PLAN_METHODS)[number];

export const AnalysePlanSchema = z.object({
  message: z.string(),
  items: z.array(z.object({
    objective_ref: z.string(),
    method: z.enum(PLAN_METHODS),
    reason: z.string(), check_first: z.string(),
    outcome: z.string(), event: z.string(), exposure: z.string(), by: z.string(), time: z.string(),
    variables: z.array(z.string()), factors: z.array(z.string()), adjusted: z.array(z.string()), tests: z.array(z.string()),
    /** How the adjusted set of a factors table was chosen: protocol (main exposure and confounders), p (crude p below 0.2), all, pick. */
    adjust_rule: z.enum(["protocol", "p", "all", "pick", ""]),
  })),
  /** At most one figure per objective, where a figure helps; drawn by ToProt from the data. */
  figures: z.array(ChartItemSchema.extend({ objective_ref: z.string() })),
});
export type RawAnalysePlan = z.infer<typeof AnalysePlanSchema>;
type RawItem = RawAnalysePlan["items"][number];

export type Proposal = {
  objectiveRef: string | null; method: string; methodLabel: string; params: Record<string, unknown>;
  reason: string; checkFirst: string;
  /** The plan does not include this method; the person can still see it and upgrade. */
  locked: boolean;
  /** From the protocol's planned analyses (fixed rules, no AI), or proposed by AI. */
  from: "plan" | "ai";
};
/** A figure for an objective: the Visualization Studio's settings, checked by drawing it once from the data. */
export type FigureProposal = { objectiveRef: string | null; spec: ChartSpec; label: string; reason: string };
export type AnalysePlan = { message: string; proposals: Proposal[]; figures: FigureProposal[]; /** Proposals and figures left out, with why. */ left: string[] };

export const MAX_FIGURES = 8;

/** The figure a method's result already draws, so no separate figure is needed: the forest plot of a factors table or a model. */
export function drawsWith(method: string): string | null {
  if (["associated_factors", "prevalence_ratios", "factors_continuous", "hazard_ratios", "logistic_regression", "linear_regression", "cox"].includes(method)) return "a forest plot";
  if (method === "kaplan_meier") return "survival curves";
  return null;
}

export const MAX_PROPOSALS = 14;
const one = (s: string, max: number) => s.replace(/\s+/g, " ").trim().slice(0, max);

/** A proposal's fields as the chosen method's own settings. Only keys the method has are set, and only when something was given. */
export function toParams(method: string, x: Pick<RawItem, "outcome" | "event" | "exposure" | "by" | "time" | "variables" | "factors" | "adjusted" | "tests"> & { adjust_rule?: RawItem["adjust_rule"] }): Record<string, unknown> {
  const def = METHOD_BY_ID.get(method);
  const p: Record<string, unknown> = {};
  if (!def) return p;
  const value = (key: string, kind: string): unknown => {
    switch (key) {
      case "outcome": case "col": return x.outcome;
      case "event": return kind === "level" ? x.event : x.outcome; // Kaplan-Meier and Cox take the event column itself.
      case "diseased": return x.event;
      case "reference": return kind === "variable" ? x.outcome : undefined;
      case "time": return x.time;
      case "group": case "row": return x.exposure;
      case "by": return x.by || (method === "table1" || method === "describe" || method === "findings_table" ? x.exposure : "");
      case "variables": return x.variables;
      case "factors": case "predictors": return x.factors;
      case "adjusted": return x.adjust_rule === "p" ? [] : x.adjust_rule === "all" ? x.factors : x.adjusted;
      case "adjustRule": return x.adjust_rule || (x.adjusted.length ? "pick" : "");
      case "tests": return x.tests;
      default: return undefined;
    }
  };
  for (const f of def.fields) {
    const v = value(f.key, f.kind);
    if (v === undefined || v === "" || (Array.isArray(v) && !v.length)) continue;
    p[f.key] = Array.isArray(v) ? [...new Set(v.map((s) => s.trim()).filter(Boolean))] : typeof v === "string" ? v.trim() : v;
  }
  return p;
}

/**
 * The AI's plan, checked against the dataset. A proposal whose settings validateParams refuses is left out with the reason; one for an
 * objective the protocol does not have keeps no objective link; a method the plan does not include stays, marked as locked.
 */
export function readAnalysePlan(raw: Omit<RawAnalysePlan, "figures"> & { figures?: RawAnalysePlan["figures"] }, d: Dataset, opts: { tier: unknown; objectives: string[] }): AnalysePlan {
  const refs = new Set(opts.objectives), left: string[] = [], proposals: Proposal[] = [], seen = new Set<string>();
  for (const it of raw.items) {
    if (proposals.length >= MAX_PROPOSALS) { left.push("More proposals than fit one plan; ask again for the rest."); break; }
    const def = METHOD_BY_ID.get(it.method);
    if (!def) continue;
    let params: Record<string, unknown>;
    try { params = validateParams(it.method, toParams(it.method, it), d).params; } catch (e) {
      if (!(e instanceof DataError)) throw e;
      left.push(`${def.label}${it.reason ? ` (${one(it.reason, 80)})` : ""}: ${e.message}`);
      continue;
    }
    const objectiveRef = refs.has(it.objective_ref) ? it.objective_ref : null;
    const key = `${objectiveRef}|${it.method}|${JSON.stringify(params)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    // A model too large for the events is kept, with its room said first, so the person can trim it before running.
    let checkFirst = one(it.check_first, 300);
    if (isFactorTable(it.method) && ruleOf(params) !== "p") {
      const room = modelRoom(d, params, FACTOR_MEASURE[it.method], (params.adjusted as string[] | undefined) ?? []);
      if (room && room.per < PER_COEFFICIENT) checkFirst = [roomLine(room, FACTOR_MEASURE[it.method]), checkFirst].filter(Boolean).join(" ");
    }
    proposals.push({ objectiveRef, method: it.method, methodLabel: def.label, params, reason: one(it.reason, 300), checkFirst, locked: !canUseMethod(opts.tier, it.method), from: "ai" });
  }
  // Figures: one per objective, each drawn once from the data to check it.
  const figures: FigureProposal[] = [], drawn = new Set<string>();
  for (const f of raw.figures ?? []) {
    if (figures.length >= MAX_FIGURES) break;
    const objectiveRef = refs.has(f.objective_ref) ? f.objective_ref : null;
    if (drawn.has(objectiveRef ?? "")) continue;
    const c = readChart(f, d);
    if (!c.ok) { left.push(`Figure, ${c.error}`); continue; }
    drawn.add(objectiveRef ?? "");
    figures.push({ objectiveRef, spec: c.spec, label: chartLabel(c.spec.kind), reason: c.reason });
  }
  return { message: one(raw.message, 600), proposals, figures, left };
}

/**
 * Without AI: the protocol's planned analyses that this dataset can run, filled from their outcome and exposure, and for models and
 * "factors associated with" tables from the protocol's exposures and covariates too.
 */
export function planFromProtocol(items: PlannedItem[], d: Dataset, tier: unknown, roles?: { exposures: string[]; covariates: string[] } | null): Proposal[] {
  const out: Proposal[] = [];
  for (const it of items) {
    if (!it.methodId || it.state !== "not_run") continue;
    try {
      const filled = plannedParams(it, d, roles ?? null);
      const { params } = validateParams(it.methodId, filled, d);
      out.push({ objectiveRef: it.objectiveRef || null, method: it.methodId, methodLabel: it.methodLabel, params, reason: "Planned in the protocol.", checkFirst: "", locked: !canUseMethod(tier, it.methodId), from: "plan" });
    } catch (e) { if (!(e instanceof DataError)) throw e; }
  }
  return out;
}

/** The variables of a proposal as one line: "Anaemia by age, sex and region, adjusted for age and sex". */
export function proposalSummary(p: Pick<Proposal, "params">, labelOf: (name: string) => string = (n) => n): string {
  const x = p.params, list = (v: unknown) => { const a = (Array.isArray(v) ? v : []).map((n) => labelOf(String(n))); return a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`; };
  const main = (x.outcome ?? x.col ?? x.reference ?? x.event ?? "") as string;
  const bits = [
    main && labelOf(main),
    x.time && `over ${labelOf(String(x.time))}`,
    (x.group ?? x.row) && `by ${labelOf(String(x.group ?? x.row))}`,
    Array.isArray(x.factors) && x.factors.length && `with ${list(x.factors)}`,
    Array.isArray(x.predictors) && x.predictors.length && `with ${list(x.predictors)}`,
    Array.isArray(x.tests) && x.tests.length && `tests: ${list(x.tests)}`,
    Array.isArray(x.variables) && x.variables.length && list(x.variables),
    x.by && `by ${labelOf(String(x.by))}`,
    x.adjustRule === "p" ? `adjusted for factors with a crude p-value below ${(x.cutoff as number | undefined) ?? DEFAULT_CUTOFF}`
      : Array.isArray(x.adjusted) && x.adjusted.length && `adjusted for ${list(x.adjusted)}${x.adjustRule === "protocol" ? " (the protocol's confounders)" : ""}`,
  ].filter(Boolean);
  return bits.join(", ");
}
