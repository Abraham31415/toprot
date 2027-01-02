// Planned analyses in Data Studio. The protocol's analysis plan (protocol_versions.analysis_plan) lists, for each objective, the
// outcome, the exposure or group and the method. Here each row is matched to a Data Studio method and to this dataset's columns, so
// it can be run with its inputs filled in, and to the saved results that answer it, so its state shows (not run, done, out of date).
// Pure, for tests.

import { METHOD_BY_ID, METHODS } from "./engine/registry";
import type { PlannedAnalysis } from "@/lib/protocol/objective-links";

/** Older free-text methods (the protocol's suggestions before Data Studio methods could be picked) and the method each means. */
const LEGACY: Record<string, string> = {
  "descriptive statistics": "describe",
  "chi-square test": "crosstab",
  "chi square test": "crosstab",
  "fisher's exact test": "crosstab",
  "t-test": "ttest_ind",
  "t test": "ttest_ind",
  "paired t-test": "ttest_paired",
  "mann-whitney u test": "mannwhitney",
  "anova": "anova_oneway",
  "kruskal-wallis test": "kruskal",
  "correlation": "correlation",
  "linear regression": "linear_regression",
  "logistic regression": "logistic_regression",
  "bivariate and multivariable analysis": "associated_factors",
  "bivariate and multivariable logistic regression": "associated_factors",
  "prevalence ratios": "prevalence_ratios",
  "modified poisson regression": "prevalence_ratios",
  "bivariate and multivariable linear regression": "factors_continuous",
  "bivariate and multivariable cox regression": "hazard_ratios",
  "poisson regression": "glm",
  "kaplan-meier and log-rank test": "kaplan_meier",
  "cox regression": "cox",
  "sensitivity and specificity": "diagnostic",
  "kappa agreement": "kappa",
};

/** The Data Studio method a planned row names: its method_id, or a method whose name matches the typed text. Null when none does. */
export function methodIdOf(row: Pick<PlannedAnalysis, "method" | "method_id">): string | null {
  if (row.method_id && METHOD_BY_ID.has(row.method_id)) return row.method_id;
  const t = row.method.trim().toLowerCase();
  if (!t) return null;
  const byLabel = METHODS.find((m) => m.label.toLowerCase() === t);
  if (byLabel) return byLabel.id;
  return LEGACY[t] ?? null;
}

/**
 * The inputs of a method filled in from a planned outcome and exposure (dataset column names). Only fields the method has are set;
 * the analysis form still checks the variable types before anything runs.
 */
export function prefillParams(methodId: string, outcome: string | null, exposure: string | null): Record<string, unknown> {
  const o = outcome || undefined, e = exposure || undefined;
  const both = [o, e].filter((x): x is string => !!x);
  const p: Record<string, unknown> = {};
  const set = (k: string, v: unknown) => { if (v !== undefined && !(Array.isArray(v) && !v.length)) p[k] = v; };
  switch (methodId) {
    case "describe": case "table1": set("variables", o ? [o] : []); set("by", e); break;
    case "frequencies": case "findings_table": set("variables", both); break;
    case "normality": set("variable", o); set("by", e); break;
    case "crosstab": set("row", e); set("col", o); break;
    case "ttest_one": case "bootstrap_ci": set("variable", o); break;
    case "ttest_ind": case "anova_oneway": case "mannwhitney": case "kruskal": case "permutation_test": set("outcome", o); set("group", e); break;
    case "ttest_paired": case "wilcoxon": case "mcnemar": case "kappa": case "bland_altman": set("a", o); set("b", e); break;
    case "correlation": case "friedman": case "cochran_q": case "reliability": case "pca": set("variables", both); break;
    case "partial_correlation": set("y", o); set("x", e); break;
    case "linear_regression": case "logistic_regression": case "glm": case "multinomial_logistic": case "ordinal_logistic": set("outcome", o); set("predictors", e ? [e] : []); break;
    case "associated_factors": case "prevalence_ratios": case "factors_continuous": case "hazard_ratios": set("outcome", o); set("factors", e ? [e] : []); break;
    case "diagnostic_compare": set("reference", o); set("tests", e ? [e] : []); break;
    case "anova_factorial": set("outcome", o); set("factors", e ? [e] : []); break;
    case "risk_2x2": case "mantel_haenszel": set("outcome", o); set("exposure", e); break;
    case "diagnostic": set("reference", o); set("test", e); break;
    case "roc": set("reference", o); set("score", e); break;
    case "kaplan_meier": set("event", o); set("group", e); break;
    case "cox": set("event", o); set("predictors", e ? [e] : []); break;
    case "multiple_imputation": case "gee": case "mixed_linear": set("outcome", o); set("predictors", e ? [e] : []); break;
    default: break;
  }
  return p;
}

/** JSON with sorted keys, so two settings objects can be compared whatever order their keys were written in. */
export function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${stableJson((v as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(v ?? null);
}

/** Whether two saved results are the same analysis (same dataset, method and settings), so a newer one can stand in for an older. */
export function sameAnalysis(a: { dataset_id: string; method: string; config: unknown }, b: { dataset_id: string; method: string; config: unknown }): boolean {
  return a.dataset_id === b.dataset_id && a.method === b.method && stableJson(a.config) === stableJson(b.config);
}

/**
 * Which result of a series of re-runs to show: the newest of each analysis (same dataset, method and settings). Keeps input order.
 * A newest run with no objective link takes the link of an older run, since re-runs made before links were carried over have none.
 */
export function newestOfEach<T extends { id: string; dataset_id: string; method: string; config: unknown; created_at: string; objective_ref?: string | null }>(rows: T[]): T[] {
  const best = new Map<string, T>(), link = new Map<string, string>();
  const keyOf = (r: T) => `${r.dataset_id}|${r.method}|${stableJson(r.config)}`;
  for (const r of rows) {
    const k = keyOf(r);
    const cur = best.get(k);
    if (!cur || r.created_at > cur.created_at) best.set(k, r);
    if (r.objective_ref) { const prev = link.get(`${k}|at`); if (!prev || r.created_at > prev) { link.set(k, r.objective_ref); link.set(`${k}|at`, r.created_at); } }
  }
  const keep = new Set([...best.values()].map((r) => r.id));
  return rows.filter((r) => keep.has(r.id)).map((r) => (r.objective_ref || !link.has(keyOf(r)) ? r : { ...r, objective_ref: link.get(keyOf(r))! }));
}

export type PlanAnalysisRef = { id: string; method: string; config: Record<string, unknown>; version_id: string; created_at: string; objective_ref?: string | null };

export type PlannedState = "not_run" | "done" | "out_of_date" | "not_in_dataset" | "no_method";

export type PlannedItem = {
  index: number; objectiveRef: string; methodId: string | null; methodLabel: string;
  outcomeSlug: string; exposureSlug: string; outcomeName: string; exposureName: string;
  /** This dataset's columns for the outcome and exposure, or null when the dataset does not hold them. */
  outcomeColumn: string | null; exposureColumn: string | null;
  state: PlannedState; result: PlanAnalysisRef | null;
};

/**
 * Each planned row as it stands in one dataset. A column is found through the protocol variable's link to this dataset
 * (ds_variable_mappings), or failing that a column with the variable's own name (as collected datasets have). A row is done when a
 * saved result of this dataset answers the same objective with the same method and uses the outcome column, and out of date when
 * that result was computed on an earlier version.
 */
export function plannedItems(opts: {
  plan: PlannedAnalysis[]; columns: string[]; mappings: { slug: string; column: string }[]; variableNames: Record<string, string>;
  analyses: PlanAnalysisRef[]; currentVersionId: string | null;
}): PlannedItem[] {
  const cols = new Set(opts.columns);
  const mapped = new Map(opts.mappings.filter((m) => cols.has(m.column)).map((m) => [m.slug, m.column]));
  const columnOf = (slug: string) => (!slug ? null : mapped.get(slug) ?? (cols.has(slug) ? slug : null));
  return opts.plan.map((row, index) => {
    const methodId = methodIdOf(row);
    const outcomeColumn = columnOf(row.outcome), exposureColumn = columnOf(row.exposure);
    const uses = (a: PlanAnalysisRef) => !outcomeColumn || JSON.stringify(a.config).includes(JSON.stringify(outcomeColumn));
    const matches = methodId
      ? opts.analyses.filter((a) => a.method === methodId && (a.objective_ref ?? null) === (row.objective_ref || null) && uses(a)).sort((a, b) => b.created_at.localeCompare(a.created_at))
      : [];
    const result = matches[0] ?? null;
    const missingVar = (!!row.outcome && !outcomeColumn) || (!!row.exposure && !exposureColumn);
    const state: PlannedState = !methodId ? "no_method" : result ? (result.version_id === opts.currentVersionId ? "done" : "out_of_date") : missingVar || (!row.outcome && !row.exposure) ? "not_in_dataset" : "not_run";
    return {
      index, objectiveRef: row.objective_ref, methodId, methodLabel: methodId ? METHOD_BY_ID.get(methodId)!.label : row.method || "No method",
      outcomeSlug: row.outcome, exposureSlug: row.exposure,
      outcomeName: row.outcome ? opts.variableNames[row.outcome] ?? row.outcome : "", exposureName: row.exposure ? opts.variableNames[row.exposure] ?? row.exposure : "",
      outcomeColumn, exposureColumn, state, result,
    };
  });
}
