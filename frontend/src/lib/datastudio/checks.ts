// Data checks (Data Studio follow-up, cleaning PR): rules a clean dataset should meet, across variables as well as within one, and
// the rows that break them. A rule is an expression in the computed-variable language that should be true for every row, for
// example `discharge_date >= admission_date` or `not (sex == "M" and pregnant == 1)`. Rows where it is false break the rule; rows
// where it cannot be worked out (a value is missing) are counted apart. Also: rows behind each quality-profile issue, and records
// that share an ID, side by side. Pure, for tests.

import { evaluate, parseExpr, referencedVariables } from "./expr";
import { colIndex, DataError, isMissing, nRows, type Cell, type Dataset } from "./types";

export type CheckRule = { id: string; name: string; expr: string; source?: "user" | "range" | "skip" };
export type CheckResult = { rule: CheckRule; failing: number[]; unknown: number; error: string | null };

/** Reads a cell for an expression, with the variable's missing codes (88, 99) read as missing. */
function reader(d: Dataset) {
  const idx = new Map(d.variables.map((v, j) => [v.name, j]));
  return (i: number) => (name: string): Cell => {
    const j = idx.get(name);
    if (j === undefined) throw new DataError(`There is no variable "${name}".`);
    const c = d.columns[j][i];
    return isMissing(d.variables[j], c) ? null : c;
  };
}

/** Runs one rule over every row. A rule that does not parse or names a missing variable reports the error instead. */
export function runCheck(d: Dataset, rule: CheckRule): CheckResult {
  let tree;
  try {
    tree = parseExpr(rule.expr);
    for (const v of referencedVariables(tree)) colIndex(d, v);
  } catch (e) { return { rule, failing: [], unknown: 0, error: (e as Error).message }; }
  const row = reader(d);
  const failing: number[] = [];
  let unknown = 0;
  for (let i = 0; i < nRows(d); i++) {
    const r = evaluate(tree, row(i));
    if (r === null) unknown++;
    else if (r === 0 || r === "") failing.push(i);
  }
  return { rule, failing, unknown, error: null };
}

const quote = (name: string) => (/^[A-Za-z_][A-Za-z0-9_.]*$/.test(name) ? name : `\`${name}\``);
const lit = (v: string | number) => (typeof v === "number" || /^-?\d+(\.\d+)?$/.test(v) ? String(v) : JSON.stringify(v));

/** Questions asked only after a given answer to another question (a form's skip logic), as variable names and the answer's code. */
export type SkipRule = { child: string; parent: string; value: string | number; childText?: string; parentText?: string };

/**
 * Checks worth having for this dataset: each variable's valid range, and for a form's dataset each skip pattern (a question answered
 * only when the question before it had the answer that asks it). Suggestions the person has already added are left out.
 */
export function suggestedChecks(d: Dataset, skips: SkipRule[] = [], existing: CheckRule[] = []): CheckRule[] {
  const have = new Set(existing.map((r) => r.expr.replace(/\s+/g, "")));
  const out: CheckRule[] = [];
  for (const v of d.variables) {
    if (v.type !== "numeric" || (v.validMin === undefined && v.validMax === undefined)) continue;
    const parts = [v.validMin !== undefined ? `${quote(v.name)} >= ${v.validMin}` : "", v.validMax !== undefined ? `${quote(v.name)} <= ${v.validMax}` : ""].filter(Boolean);
    out.push({ id: `range:${v.name}`, name: `${v.label || v.name} within ${v.validMin ?? "any"} to ${v.validMax ?? "any"}`, expr: `is_missing(${quote(v.name)}) or (${parts.join(" and ")})`, source: "range" });
  }
  const names = new Set(d.variables.map((v) => v.name));
  for (const s of skips) {
    if (!names.has(s.child) || !names.has(s.parent)) continue;
    out.push({
      id: `skip:${s.child}`, source: "skip",
      name: `${s.childText || s.child} answered only when ${s.parentText || s.parent} is ${s.value}`,
      expr: `${quote(s.parent)} == ${lit(s.value)} or is_missing(${quote(s.child)})`,
    });
  }
  return out.filter((r) => !have.has(r.expr.replace(/\s+/g, "")));
}

/** Cleans a list of rules read from storage: known keys only, at most 100, each with a name and an expression. */
export function cleanRules(raw: unknown): CheckRule[] {
  if (!Array.isArray(raw)) return [];
  const out: CheckRule[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const x = r as Record<string, unknown>;
    const id = typeof x.id === "string" ? x.id.slice(0, 80) : "", name = typeof x.name === "string" ? x.name.trim().slice(0, 200) : "", expr = typeof x.expr === "string" ? x.expr.trim().slice(0, 2000) : "";
    if (!id || !expr) continue;
    out.push({ id, name: name || expr.slice(0, 200), expr, source: x.source === "range" || x.source === "skip" ? x.source : "user" });
    if (out.length >= 100) break;
  }
  return out;
}

export type IssueKind = "missing" | "range" | "future" | "duplicate";

/** The rows behind a quality-profile issue on one variable, so they can be shown in the data grid. */
export function issueRows(d: Dataset, name: string, kind: IssueKind, today = new Date().toISOString().slice(0, 10)): number[] {
  const j = colIndex(d, name), v = d.variables[j], col = d.columns[j];
  const out: number[] = [];
  if (kind === "duplicate") {
    const seen = new Map<string, number[]>();
    col.forEach((c, i) => { if (!isMissing(v, c)) { const k = String(c); seen.set(k, [...(seen.get(k) ?? []), i]); } });
    for (const rows of seen.values()) if (rows.length > 1) out.push(...rows);
    return out.sort((a, b) => a - b);
  }
  col.forEach((c, i) => {
    if (kind === "missing") { if (isMissing(v, c)) out.push(i); return; }
    if (isMissing(v, c)) return;
    if (kind === "range" && typeof c === "number" && ((v.validMin !== undefined && c < v.validMin) || (v.validMax !== undefined && c > v.validMax))) out.push(i);
    if (kind === "future" && typeof c === "string" && c.slice(0, 10) > today) out.push(i);
  });
  return out;
}

export type DuplicateGroup = { key: string; rows: number[]; differing: string[] };

/** Records that share a value of the ID variable, with the variables whose values differ between them. */
export function duplicateGroups(d: Dataset, id: string): DuplicateGroup[] {
  const rows = issueRows(d, id, "duplicate");
  const j = colIndex(d, id);
  const groups = new Map<string, number[]>();
  for (const i of rows) { const k = String(d.columns[j][i]); groups.set(k, [...(groups.get(k) ?? []), i]); }
  return [...groups.entries()].map(([key, rs]) => ({
    key, rows: rs,
    differing: d.variables.filter((_, c) => new Set(rs.map((i) => JSON.stringify(d.columns[c][i] ?? null))).size > 1).map((v) => v.name),
  }));
}
