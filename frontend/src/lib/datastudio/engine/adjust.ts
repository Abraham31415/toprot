// "Adjust for": how the adjusted model of a factors table is chosen, and how much room the data give it. The rule travels with the
// analysis's settings, so the result, its methods text and the AI steps that read it can say how the set was chosen. Pure, for tests.

import type { Dataset } from "../types";
import { completeRows, levels } from "./common";
import { asCategory, defaultEvent, type Measure } from "./factors";

/** protocol: the main exposure and the protocol's confounders; p: factors with a crude p-value below the cut-off; all; pick: by hand. */
export type AdjustRule = "protocol" | "p" | "all" | "pick";
export const ADJUST_RULES: { value: AdjustRule; label: string }[] = [
  { value: "protocol", label: "Main exposure and the protocol's confounders" },
  { value: "p", label: "Factors with a crude p-value below a cut-off" },
  { value: "all", label: "All factors" },
  { value: "pick", label: "You pick" },
];
/** The cut-off used when the rule is p and none is given. */
export const DEFAULT_CUTOFF = 0.2;
/** The usual minimum of events (people, for a measurement) for each coefficient of the adjusted model. */
export const PER_COEFFICIENT = 10;

export const FACTOR_MEASURE: Record<string, Measure> = { associated_factors: "or", prevalence_ratios: "pr", factors_continuous: "beta", hazard_ratios: "hr" };
export const isFactorTable = (method: string) => method in FACTOR_MEASURE;

export const ruleOf = (p: Record<string, unknown>): AdjustRule => (["protocol", "p", "all", "pick"].includes(p.adjustRule as string) ? (p.adjustRule as AdjustRule) : "pick");

/**
 * The protocol's set among the factors, in the factors' order: the main exposure (the first factor the protocol names as an exposure)
 * and every factor it names as a covariate. An objective's own exposure comes first in the factors when it is planned.
 */
export function protocolSet(factors: string[], roles: { exposures: string[]; covariates: string[] }): string[] {
  const main = factors.find((f) => roles.exposures.includes(f));
  return factors.filter((f) => f === main || roles.covariates.includes(f));
}

/** The adjusted set a rule gives before the crude results are known: the p rule is settled when the analysis runs. */
export function adjustedFor(p: Record<string, unknown>, roles: { exposures: string[]; covariates: string[] } | null): string[] {
  const factors = (p.factors as string[] | undefined) ?? [], rule = ruleOf(p);
  if (rule === "all") return [...factors];
  if (rule === "protocol" && roles) return protocolSet(factors, roles);
  return ((p.adjusted as string[] | undefined) ?? []).filter((f) => factors.includes(f));
}

export type Room = {
  /** People with complete data for the adjusted model, and the events that limit it (the smaller outcome group; everyone for a measurement). */
  n: number; events: number; coefficients: number;
  /** Events for each coefficient, and how many coefficients the data support at about 10 each. */
  per: number; supports: number;
};

/** How much room the data give an adjusted model of these factors: counted the way the engine counts it, before anything is fitted. */
export function modelRoom(d: Dataset, p: Record<string, unknown>, measure: Measure, adjusted: string[]): Room | null {
  const outcome = p.outcome as string | undefined, time = p.time as string | undefined;
  const has = (n: string | undefined) => !!n && d.variables.some((v) => v.name === n);
  if (!has(outcome) || !adjusted.length || !adjusted.every(has) || (measure === "hr" && !has(time))) return null;
  const need = [outcome!, ...(measure === "hr" ? [time!] : [])];
  let rows = completeRows(d, [...need, ...adjusted]);
  if (!rows.length) return null;
  const forced = new Set((p.asCategorical as string[] | undefined) ?? []);
  const col = (n: string) => d.variables.findIndex((v) => v.name === n);
  // The engine decides what is a category among everyone with the outcome recorded, and counts levels among the people in the model.
  const withOutcome = completeRows(d, need);
  const category = new Map(adjusted.map((f) => [f, asCategory(d, f, withOutcome, forced)]));
  const yj = col(outcome!);
  let isYes = (i: number) => (void i, true);
  if (measure !== "beta") {
    const ly = levels(d, yj, withOutcome);
    if (measure !== "hr" && ly.length !== 2) return null;
    const ev = (p.event as string | undefined) ?? defaultEvent(d.variables[yj], ly);
    isYes = (i) => String(d.columns[yj][i]) === ev;
  }
  // As the engine does: a category in which everyone or no one has the outcome (no one, for prevalence and hazard ratios) is set aside.
  const empty = (yes: number, n: number) => (measure === "or" ? !yes || yes === n : measure !== "beta" && !yes);
  for (let again = measure !== "beta"; again;) {
    again = false;
    for (const f of adjusted) {
      if (!category.get(f)) continue;
      const j = col(f);
      for (const l of levels(d, j, rows)) {
        const here = rows.filter((i) => String(d.columns[j][i]) === l);
        if (empty(here.filter(isYes).length, here.length)) { rows = rows.filter((i) => String(d.columns[j][i]) !== l); again = true; }
      }
    }
  }
  if (!rows.length) return null;
  const coefficients = adjusted.reduce((k, f) => k + (category.get(f) ? Math.max(0, levels(d, col(f), rows).length - 1) : 1), 0);
  const yes = rows.filter(isYes).length;
  const events = measure === "beta" ? rows.length : measure === "hr" ? yes : Math.min(yes, rows.length - yes);
  if (!coefficients) return null;
  return { n: rows.length, events, coefficients, per: events / coefficients, supports: Math.floor(events / PER_COEFFICIENT) };
}

/** One line on the model's room, for the form and the plan: "About 6.2 events for each of 5 coefficients. Your data support about 3." */
export function roomLine(r: Room, measure: Measure): string {
  const unit = measure === "beta" ? "people" : "events";
  const per = r.per >= 100 ? Math.round(r.per).toString() : r.per.toFixed(1);
  const base = `About ${per} ${unit} for each of the ${r.coefficients} coefficient${r.coefficients === 1 ? "" : "s"} (${r.events} ${unit}).`;
  return r.per < PER_COEFFICIENT ? `${base} About 10 is the usual minimum; your data support about ${r.supports}.` : base;
}
