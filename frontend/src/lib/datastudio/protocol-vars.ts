// Protocol variables inside Data Studio (Data Studio follow-up, PR C). A protocol variable is linked to one dataset column
// (ds_variable_mappings). Here the links are shown on the dataset's variables, follow renamed columns, and fill analysis forms from
// the variables' roles in the protocol (outcome, exposure, covariate). Pure, for tests.

import { protocolSet } from "./engine/adjust";
import type { Operation } from "./transform";
import { prefillParams } from "./planned";

export type ProtocolVar = {
  slug: string; name: string; type: string; role: "exposure" | "outcome" | "covariate" | "identifier" | "other" | string;
  unit?: string | null; description?: string | null;
};

/** The "factors associated with" tables: the protocol's exposures and covariates fill their factors. */
const FACTOR_TABLES = new Set(["associated_factors", "prevalence_ratios", "factors_continuous", "hazard_ratios"]);

/** Where each column of the saved data ends up after these steps: its new name, or null when a step deleted it. Unchanged columns are left out. */
export function columnFate(ops: Operation[]): Map<string, string | null> {
  const now = new Map<string, string | null>(); // original name -> current name
  const current = (orig: string) => (now.has(orig) ? now.get(orig)! : orig);
  const originalsAt = (name: string) => {
    const out: string[] = [];
    for (const [o, c] of now) if (c === name) out.push(o);
    // A column not yet touched is its own original, unless another original has taken that name since.
    if (!now.has(name) && ![...now.values()].includes(name)) out.push(name);
    return out;
  };
  for (const op of ops) {
    if (op.op === "rename") for (const o of originalsAt(op.from)) now.set(o, op.to);
    else if (op.op === "delete_columns") for (const n of op.names) for (const o of originalsAt(n)) now.set(o, null);
  }
  for (const [o] of now) if (current(o) === o) now.delete(o);
  return now;
}

/** The changes to make to a dataset's protocol links after saving steps: links to move to a new column name, and links to remove. */
export function mappingChanges(links: { slug: string; column: string }[], ops: Operation[]): { move: { slug: string; column: string }[]; remove: string[] } {
  const fate = columnFate(ops);
  const move: { slug: string; column: string }[] = [], remove: string[] = [];
  for (const l of links) {
    if (!fate.has(l.column)) continue;
    const to = fate.get(l.column)!;
    if (to === null) remove.push(l.slug); else move.push({ slug: l.slug, column: to });
  }
  return { move, remove };
}

/** This dataset's columns for each protocol role, from the links: the outcome (when there is exactly one), exposures and covariates. */
export function roleColumns(vars: ProtocolVar[], links: { slug: string; column: string }[], columns: string[]): { outcome: string | null; exposures: string[]; covariates: string[] } {
  const cols = new Set(columns);
  const colOf = new Map(links.filter((l) => cols.has(l.column)).map((l) => [l.slug, l.column]));
  const pick = (role: string) => vars.filter((v) => v.role === role).map((v) => colOf.get(v.slug)).filter((c): c is string => !!c);
  const outcomes = pick("outcome");
  return { outcome: outcomes.length === 1 ? outcomes[0] : null, exposures: pick("exposure"), covariates: pick("covariate") };
}

const MODELS = new Set(["linear_regression", "logistic_regression", "glm", "multinomial_logistic", "ordinal_logistic", "cox", "multiple_imputation", "gee", "mixed_linear"]);

/**
 * An analysis form filled from the protocol's roles, for a method picked with nothing filled in yet. Models take the exposures and
 * covariates as predictors; other methods take the outcome and the first exposure. Empty when the protocol names no linked outcome.
 */
export function rolePrefill(methodId: string, roles: { outcome: string | null; exposures: string[]; covariates: string[] }): Record<string, unknown> {
  if (!roles.outcome) return {};
  const p = prefillParams(methodId, roles.outcome, roles.exposures[0] ?? null);
  if (MODELS.has(methodId)) {
    const predictors = [...new Set([...roles.exposures, ...roles.covariates])].filter((c) => c !== roles.outcome);
    if (predictors.length) p.predictors = predictors;
  }
  // The protocol's exposures and covariates are the factors. The adjusted model holds the main exposure and the protocol's confounders
  // (its covariates), chosen before the data were seen; the other exposures are reported crude unless the person adds them.
  if (FACTOR_TABLES.has(methodId)) {
    const factors = [...new Set([...roles.exposures, ...roles.covariates])].filter((c) => c !== roles.outcome);
    if (factors.length) { p.factors = factors; p.adjustRule = "protocol"; p.adjusted = protocolSet(factors, roles); }
  }
  return p;
}
