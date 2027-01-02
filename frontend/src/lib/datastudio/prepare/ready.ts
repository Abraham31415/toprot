// "Ready for each objective" in Prepare with AI: whether each analysis the protocol plans can run on this dataset as it stands, and,
// when it cannot, the step that would make it ready. The planned analysis is filled the way Data Studio fills it (the planned outcome and
// exposure, with the protocol's exposures and covariates as factors), and each column is held to what the method needs with the same
// checks a run uses. Fixed rules, no credits. Pure, for tests.

import type { Definition } from "@/lib/protocol/front-matter";
import type { ObjectiveOption } from "@/lib/protocol/objective-links";
import { fitsFilter, validateParams } from "../engine/params";
import { METHOD_BY_ID } from "../engine/registry";
import { prefillParams, type PlannedItem } from "../planned";
import { rolePrefill } from "../protocol-vars";
import { DataError, type Dataset } from "../types";
import { describeColumns, words, type ColumnInfo } from "./columns";

export type Roles = { exposures: string[]; covariates: string[] };
/** A request to put in the box: AI with the person's own words, or the protocol comparison, which uses no AI. */
export type Fix = { fill: string; task: "protocol" | null; column?: string };
export type ReadyItem = { index: number; methodLabel: string; state: "ready" | "done" | "fix"; text: string; fix: Fix | null };
export type ObjectiveReady = { ref: string; title: string; items: ReadyItem[] };

const STOP = new Set(["the", "and", "of", "in", "a", "an", "or", "with", "for", "to", "by", "at", "on", "per", "number", "n", "years", "yrs", "mmhg", "score"]);
const sig = (s: string) => words(s).filter((w) => w.length > 1 && !STOP.has(w));

/**
 * The operational definition that defines a column: most of its term's words are in the column's name, label or protocol variable.
 * "Visual impairment" defines a column labelled "Visual impairment"; "Age group" defines "Age (years)".
 */
export function definitionFor(names: string[], definitions: Definition[] = []): Definition | null {
  const have = new Set(names.flatMap(sig));
  let best: { d: Definition; score: number } | null = null;
  for (const d of definitions) {
    const term = [...new Set(sig(d.term))];
    if (!term.length || !d.definition.trim()) continue;
    const shared = term.filter((w) => have.has(w)).length;
    if (shared < Math.max(1, Math.ceil(term.length / 2))) continue;
    const score = shared / term.length;
    if (!best || score > best.score) best = { d, score };
  }
  return best?.d ?? null;
}

/** The inputs Data Studio fills for a planned analysis: its outcome and exposure, and the protocol's roles for the lists. */
export function plannedParams(it: PlannedItem, d: Dataset, roles: Roles | null): Record<string, unknown> {
  const p = prefillParams(it.methodId ?? "", it.outcomeColumn, it.exposureColumn);
  if (roles && it.outcomeColumn && it.methodId) {
    const more = rolePrefill(it.methodId, { outcome: it.outcomeColumn, exposures: [...new Set([...(it.exposureColumn ? [it.exposureColumn] : []), ...roles.exposures])], covariates: roles.covariates });
    for (const k of ["factors", "adjusted", "predictors"]) if (Array.isArray(more[k]) && (more[k] as unknown[]).length) p[k] = more[k];
    if (more.adjustRule) p.adjustRule = more.adjustRule;
  }
  if (roles && (it.methodId === "table1" || it.methodId === "describe") && !(Array.isArray(p.variables) && p.variables.length)) {
    const cols = new Set(d.variables.map((v) => v.name));
    const vars = [...new Set([...roles.exposures, ...roles.covariates, ...(it.outcomeColumn ? [it.outcomeColumn] : [])])].filter((c) => cols.has(c) && c !== p.by);
    if (vars.length) p.variables = vars;
  }
  return p;
}

/** A method's name inside a sentence: "Factors associated with an outcome: prevalence ratios" is "prevalence ratios". */
export const methodName = (label: string) => { const x = label.includes(":") ? label.slice(label.indexOf(":") + 1) : label; return x.replace(/\s*\(.*\)\s*$/, "").trim().replace(/^[A-Z](?![A-Z])/, (c) => c.toLowerCase()); };

const as = (def: Definition | null) => (def ? `, as my protocol defines ${def.term.trim()}` : "");

/** What is wrong with one column for one field, in plain words, and the step that fixes it. */
function columnProblem(filter: string, c: ColumnInfo, method: string, protocolName: string, definitions: Definition[]): { text: string; fix: Fix | null } | null {
  const def = definitionFor([c.name, c.label, protocolName], definitions);
  switch (filter) {
    case "binary":
      if (c.kind === "number") return { text: `${c.label} is a number, and ${method} needs yes or no.`, fix: { fill: `Make a yes/no column from ${c.label}${as(def)}`, task: null, column: c.name } };
      return { text: `${c.label} has ${c.distinct} answers, and ${method} needs yes or no.`, fix: c.kind === "category" ? { fill: `Group the answers of ${c.label} into yes and no${as(def)}`, task: null, column: c.name } : null };
    case "numeric": case "scale": case "measurement":
      if (c.kind === "acuity") return { text: `${c.label} is written as text (6/18, CF), which cannot be used as a number yet.`, fix: null };
      return { text: `${c.label} is not a measurement, and ${method} needs one.`, fix: null };
    case "categorical":
      return { text: `${c.label} has too many values to compare groups.`, fix: c.kind === "number" ? { fill: `Put ${c.label} into bands${as(def) || " with the cut-offs my protocol uses"}`, task: null, column: c.name } : null };
    default: return null;
  }
}

/** One planned analysis against the data: ready, already run, or what to fix. */
export function readyItem(it: PlannedItem, d: Dataset, roles: Roles | null, definitions: Definition[] = [], protocolNames: Record<string, string> = {}): ReadyItem {
  const base = { index: it.index, methodLabel: it.methodLabel };
  if (it.state === "done") return { ...base, state: "done", text: "Already run on this version.", fix: null };
  if (it.state === "no_method" || !it.methodId) return { ...base, state: "fix", text: "The protocol names no method Data Studio can run. Choose one in the protocol's analysis plan.", fix: null };
  if (it.state === "not_in_dataset") {
    const gone = [it.outcomeColumn ? null : it.outcomeName, it.exposureColumn || !it.exposureSlug ? null : it.exposureName].filter(Boolean);
    return { ...base, state: "fix", text: gone.length ? `${gone.join(" and ")} ${gone.length === 1 ? "has" : "have"} no column here.` : "The plan names no variable for it.", fix: gone.length ? { fill: "Compare this dataset with my protocol's variables", task: "protocol" } : null };
  }
  const def = METHOD_BY_ID.get(it.methodId)!, params = plannedParams(it, d, roles), info = new Map(describeColumns(d).map((c) => [c.name, c]));
  const method = methodName(def.label);
  for (const f of def.fields) {
    const v = params[f.key], names = (Array.isArray(v) ? v : typeof v === "string" && (f.kind === "variable") ? [v] : []) as string[];
    for (const n of names) {
      if (!fitsFilter(d, n, f.filter)) continue;
      const c = info.get(n);
      const problem = c && f.filter ? columnProblem(f.filter, c, method, protocolNames[n] ?? "", definitions) : null;
      return { ...base, state: "fix", ...(problem ?? { text: `${c?.label ?? n} does not fit ${method}.`, fix: null }) };
    }
  }
  try { validateParams(it.methodId, params, d); } catch (e) {
    if (!(e instanceof DataError)) throw e;
    return { ...base, state: "fix", text: e.message, fix: null };
  }
  return { ...base, state: "ready", text: it.state === "out_of_date" ? "Ready. Run it again on this version." : "Ready to run.", fix: null };
}

/** Every planned analysis, under its objective in the protocol's order. */
export function readiness(d: Dataset, planned: PlannedItem[], objectives: ObjectiveOption[], roles: Roles | null, definitions: Definition[] = [], protocolNames: Record<string, string> = {}): ObjectiveReady[] {
  const out = new Map<string, ObjectiveReady>();
  for (const o of objectives) out.set(o.ref, { ref: o.ref, title: `${o.short}: ${o.description}`, items: [] });
  for (const it of planned) {
    const key = out.has(it.objectiveRef) ? it.objectiveRef : "";
    if (!out.has(key)) out.set(key, { ref: "", title: "Not tied to an objective", items: [] });
    out.get(key)!.items.push(readyItem(it, d, roles, definitions, protocolNames));
  }
  return [...out.values()].filter((o) => o.items.length || o.ref);
}
