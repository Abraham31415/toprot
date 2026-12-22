// Research questions and objective links (reorganisation plan, PR 7). Every objective has a stable ref
// (protocol_objectives.ref) that survives the replace-all save and amendments. Variables, planned analyses
// (protocol_versions.analysis_plan) and saved Data Studio results (ds_analyses.objective_ref) point to it, so each analysis can
// be traced back to the objective it answers.

import type { ObjectiveType } from "./types";

export type LinkableObjective = { ref?: string | null; objective_type: ObjectiveType; description: string; research_question?: string | null };

/**
 * One planned analysis. `method` is the method as the protocol words it; `method_id` names the matching Data Studio method
 * (lib/datastudio/engine/registry.ts), so the analysis can be run from Data Studio. Older rows have no method_id.
 */
export type PlannedAnalysis = { objective_ref: string; outcome: string; exposure: string; method: string; method_id?: string };

/** Common methods offered while typing a planned analysis; any other method can be typed. */
export const PLANNED_METHODS = [
  "Descriptive statistics",
  "Chi-square test",
  "Fisher's exact test",
  "t-test",
  "Mann-Whitney U test",
  "ANOVA",
  "Kruskal-Wallis test",
  "Correlation",
  "Linear regression",
  "Logistic regression",
  "Poisson regression",
  "Kaplan-Meier and log-rank test",
  "Cox regression",
  "Sensitivity and specificity",
  "Kappa agreement",
  "Thematic analysis",
] as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_ROWS = 50;
const MAX_TEXT = 300;
const METHOD_ID = /^[a-z][a-z0-9_]{1,40}$/;

export const isRef = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

/** A new ref for an objective typed in the browser. */
export function newRef(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  // Older browsers: a version 4 UUID from Math.random is enough here, since a clash only fails the save.
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/** Gives every objective a ref, keeping the ones it has, and replacing a missing or repeated one. */
export function withRefs<T extends LinkableObjective>(objectives: T[]): (T & { ref: string })[] {
  const seen = new Set<string>();
  return objectives.map((o) => {
    let ref = isRef(o.ref) && !seen.has(o.ref) ? o.ref : newRef();
    while (seen.has(ref)) ref = newRef();
    seen.add(ref);
    return { ...o, ref };
  });
}

export type ObjectiveOption = { ref: string; label: string; short: string; description: string };

/**
 * The objectives a variable, planned analysis or result can be linked to, in order, labelled as the protocol builder shows them:
 * "General objective" and "Specific objective 1, 2, ..." (or Primary and Secondary for trials, from the given labels). Objectives
 * with no text or no ref are left out.
 */
export function objectiveOptions(
  objectives: LinkableObjective[],
  labels: { primary: string; secondary: string } = { primary: "General", secondary: "Specific" },
): ObjectiveOption[] {
  const filled = objectives.filter((o) => isRef(o.ref) && o.description.trim());
  const primaries = filled.filter((o) => o.objective_type === "primary").length;
  let p = 0;
  let s = 0;
  return filled.map((o) => {
    const primary = o.objective_type === "primary";
    const n = primary ? ++p : ++s;
    const name = primary ? `${labels.primary} objective${primaries > 1 ? ` ${n}` : ""}` : `${labels.secondary} objective ${n}`;
    const short = primary ? `${labels.primary}${primaries > 1 ? ` ${n}` : ""}` : `${labels.secondary} ${n}`;
    return { ref: o.ref as string, label: name, short, description: o.description.trim() };
  });
}

/** Unique, valid refs that are among the current objectives (or every valid ref when no list is given). */
export function cleanRefs(raw: unknown, valid?: Set<string>): string[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter(isRef))].filter((r) => !valid || valid.has(r)).slice(0, 100);
}

const text = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, MAX_TEXT) : "");

/** The stored analysis plan as clean rows: known keys only, at most 50 rows, rows with nothing in them dropped. */
export function cleanAnalysisPlan(raw: unknown): PlannedAnalysis[] {
  if (!Array.isArray(raw)) return [];
  const out: PlannedAnalysis[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object" || Array.isArray(r)) continue;
    const x = r as Record<string, unknown>;
    const row: PlannedAnalysis = { objective_ref: isRef(x.objective_ref) ? x.objective_ref : "", outcome: text(x.outcome), exposure: text(x.exposure), method: text(x.method) };
    if (typeof x.method_id === "string" && METHOD_ID.test(x.method_id)) row.method_id = x.method_id;
    if (row.objective_ref || row.outcome || row.exposure || row.method) out.push(row);
    if (out.length >= MAX_ROWS) break;
  }
  return out;
}

/** The research question to show for each objective: the main question for the general objective, its own for a specific one. */
export function researchQuestions(mainQuestion: string | null | undefined, objectives: LinkableObjective[]): { objective: string; question: string }[] {
  const out: { objective: string; question: string }[] = [];
  const main = (mainQuestion ?? "").trim();
  const general = objectives.find((o) => o.objective_type === "primary" && o.description.trim());
  if (main) out.push({ objective: general?.description.trim() ?? "", question: main });
  for (const o of objectives) {
    const q = (o.research_question ?? "").trim();
    if (o.objective_type === "secondary" && o.description.trim() && q) out.push({ objective: o.description.trim(), question: q });
  }
  return out;
}

/** Specific objectives that have text but no research question yet, numbered as in the builder. */
export function objectivesWithoutQuestion(objectives: LinkableObjective[]): number[] {
  const missing: number[] = [];
  let n = 0;
  for (const o of objectives) {
    if (o.objective_type !== "secondary" || !o.description.trim()) continue;
    n++;
    if (!(o.research_question ?? "").trim()) missing.push(n);
  }
  return missing;
}
