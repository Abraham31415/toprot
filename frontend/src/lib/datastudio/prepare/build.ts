// "Prepare with AI": from what the person chose (or AI proposed) to one ordinary Data Studio step, with its effect counted. AI only
// ever fills in a Draft. Everything here is fixed rules: a draft names columns and choices, and build() turns it into an Operation that
// already exists, runs it on a copy, and reports what it makes. Pure, for tests.

import { evaluate, referencedVariables } from "../expr";
import { apply, OperationSchema, type Operation } from "../transform";
import { DataError, isMissing, nRows, VALID_NAME, type Cell, type Dataset, type Variable } from "../types";
import { asFinding, countOf, describeColumns, findingExpr, freeName, readYes, ref, rowUnit, yesExpr, type ColumnInfo, type RowUnit } from "./columns";
import { checkedFormula, expandYesNo, inWords } from "./formula";
import { higherIsWorse, type EyePair } from "./eyes";

/** What an empty cell means, which only the person can say. Null: not answered yet. */
export type Blank = "no" | "unknown" | null;
/**
 * One condition or event: a yes/no column; a category with the answers that mean nothing was found (`no`) or not known, where every
 * other answer counts as yes; or a formula that is true when it happened.
 */
export type Part = { column: string; no?: string[]; unknown?: string[] } | { expr: string; label: string };
export type Group = { label: string; values: string[] };
/** The steps a formula cannot write, as the existing operations that do. */
export type OtherOp = Extract<Operation, { op: "bin" | "standardize" | "split_multi" }>;

export type Draft =
  | { kind: "any" | "composite" | "count"; name: string; label: string; parts: Part[]; blank: Blank }
  | { kind: "first"; name: string; label: string; columns: string[] }
  | { kind: "group"; name: string; label: string; source: string; groups: Group[]; ordered: boolean }
  | { kind: "formula"; name: string; label: string; expr: string; yesNo?: boolean; valueLabels?: Record<string, string>; said?: string[] }
  | { kind: "other"; op: OtherOp };

export type Built = {
  op: Operation;
  /** The new columns, in order, and what they hold. */
  names: string[];
  added: Dataset;
  /** The existing columns it reads. */
  reads: string[];
  /** The formula or groups in plain words, one sentence each. */
  said: string[];
  /** The result, counted. */
  counts: { label: string; n: number }[];
  /** A measurement's result: how many have a value, and its range. */
  numbers?: { n: number; min: number; median: number; max: number; missing: number };
  /** What each condition, event or source column brings. */
  parts?: { label: string; n: number; note: string }[];
  warnings: string[];
  /** Rows to look at, such as those where merged columns disagree. */
  rows?: { label: string; rows: number[] };
  unit: RowUnit;
};
export type BuildResult = { ok: true; built: Built } | { ok: false; error: string; /** A question the person must answer first. */ ask?: "blank" };

const YES_NO = { "0": "No", "1": "Yes" };
const list = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

/** Only the named columns, so a preview on a wide dataset copies no more than it reads. */
function slice(d: Dataset, names: string[]): Dataset {
  const want = new Set(names), at = d.variables.flatMap((v, j) => (want.has(v.name) ? [j] : []));
  return { variables: at.map((j) => d.variables[j]), columns: at.map((j) => d.columns[j]) };
}

const finder = (d: Dataset) => {
  const info = new Map(describeColumns(d).map((c) => [c.name, c]));
  return (name: string): ColumnInfo => {
    const c = info.get(name);
    if (!c) throw new DataError(`There is no column called "${name}".`);
    return c;
  };
};

function checkName(d: Dataset, name: string) {
  if (!name.trim()) throw new DataError("Give the new column a name.");
  if (!VALID_NAME.test(name)) throw new DataError("Use letters, digits and underscores in the new column's name, starting with a letter.");
  if (d.variables.some((v) => v.name.toLowerCase() === name.toLowerCase())) throw new DataError(`There is already a column called "${name}". Choose another name.`);
}

/** Runs an operation on the columns it reads and returns the columns it adds. */
function run(d: Dataset, op: Operation, reads: string[]): Dataset {
  const part = slice(d, reads), have = new Set(part.variables.map((v) => v.name));
  const out = apply(part, op).dataset;
  const at = out.variables.flatMap((v, j) => (have.has(v.name) ? [] : [j]));
  return { variables: at.map((j) => out.variables[j]), columns: at.map((j) => out.columns[j]) };
}

/** Counts of a new column: each category by name, or a measurement's range. */
function tally(v: Variable, col: Cell[], blankLabel = "Blank"): Pick<Built, "counts" | "numbers"> {
  const m = new Map<string, number>();
  let missing = 0;
  const nums: number[] = [];
  for (const c of col) {
    if (isMissing(v, c)) { missing++; continue; }
    m.set(String(c), (m.get(String(c)) ?? 0) + 1);
    if (typeof c === "number") nums.push(c);
  }
  const rest = missing ? [{ label: blankLabel, n: missing }] : [];
  if (v.valueLabels) return { counts: [...Object.entries(v.valueLabels).map(([k, label]) => ({ label, n: m.get(k) ?? 0 })), ...rest] };
  if (v.type === "numeric" && (v.measure === "scale" || m.size > 12)) {
    if (!nums.length) return { counts: rest };
    nums.sort((a, b) => a - b);
    const mid = nums.length >> 1;
    return { counts: [], numbers: { n: nums.length, min: nums[0], median: nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2, max: nums[nums.length - 1], missing } };
  }
  const sorted = [...m.entries()].sort((a, b) => (v.type === "numeric" ? Number(a[0]) - Number(b[0]) : b[1] - a[1]));
  return { counts: [...sorted.slice(0, 12).map(([label, n]) => ({ label, n })), ...(sorted.length > 12 ? [{ label: `${sorted.length - 12} more`, n: sorted.slice(12).reduce((s, x) => s + x[1], 0) }] : []), ...rest] };
}

// --- Any of these, composite outcome, how many -------------------------------------------------------------------------------------------

function buildParts(d: Dataset, draft: Extract<Draft, { parts: Part[] }>): BuildResult {
  const col = finder(d), unit = rowUnit(d), n = nRows(d);
  const warnings: string[] = [];
  const seen = new Set<string>();
  const parts = draft.parts.map((p) => {
    if ("column" in p) {
      const c = p.no ? asFinding(col(p.column), p.no, p.unknown ?? []) : col(p.column);
      if (!c) throw new DataError(`The answers in "${p.column}" could not be read as found or not found.`);
      if (!c.yesNo) throw new DataError(`"${p.column}" is not a yes/no column.`);
      if (seen.has(p.column)) throw new DataError(`"${p.column}" is listed twice.`);
      seen.add(p.column);
      const cells = d.columns[c.index];
      return { label: c.label, reads: [c.name], yes: p.no ? findingExpr(c) : yesExpr(c), filled: p.no ? findingExpr(c, true) : yesExpr(c, true), c, finding: !!p.no, read: (i: number) => readYes(c, cells[i]), empty: (i: number) => cells[i] === null || cells[i] === "" };
    }
    const src = expandYesNo(p.expr, d), tree = checkedFormula(src, d), reads = referencedVariables(tree);
    if (!reads.length) throw new DataError(`"${p.label}" does not use any column.`);
    const s = slice(d, reads), at = new Map(s.variables.map((v, j) => [v.name, j]));
    const row = (i: number) => (name: string) => { const j = at.get(name)!; const x = s.columns[j][i]; return isMissing(s.variables[j], x) ? null : x; };
    const read = (i: number) => { const r = evaluate(tree, row(i)); return r === null ? null : typeof r === "number" && r !== 0 ? 1 : 0; };
    return { label: p.label || inWords(tree, d), reads, yes: `(${src})`, filled: `coalesce((${src}), 0)`, c: null, read, empty: (i: number) => read(i) === null, said: inWords(tree, d) };
  });
  if (parts.length < (draft.kind === "count" || parts.some((p) => "finding" in p && p.finding) ? 1 : 2)) throw new DataError(draft.kind === "count" ? "Tick at least one column." : "Tick at least two columns.");
  checkName(d, draft.name);

  const yes = parts.map(() => 0), no = parts.map(() => 0), blank = parts.map(() => 0);
  let anyEmpty = false, allEmpty = 0;
  for (let i = 0; i < n; i++) {
    let empties = 0;
    parts.forEach((p, k) => { const r = p.read(i); if (r === 1) yes[k]++; else if (r === 0) no[k]++; else blank[k]++; if (p.empty(i)) empties++; });
    if (empties) anyEmpty = true;
    if (empties === parts.length) allEmpty++;
  }
  const partRows = parts.map((p, k) => ({ label: p.label, n: yes[k], note: blank[k] ? `${blank[k].toLocaleString("en-GB")} blank or not known` : "" }));
  if (anyEmpty && !draft.blank) return { ok: false, error: "Say what a blank cell means first.", ask: "blank" };
  const blankIsNo = draft.blank === "no";
  const exprs = parts.map((p) => (blankIsNo ? p.filled : p.yes));
  const expr = draft.kind === "count" ? `sum(${exprs.join(", ")})` : exprs.join(" or ");
  if (draft.kind === "count" && exprs.length > 100) throw new DataError("Count at most 100 columns at a time.");
  const names = parts.map((p) => p.label);
  const said = draft.kind === "count"
    ? [`Counts how many of these are yes: ${list(names)}.`, ...(anyEmpty ? [blankIsNo ? "A blank counts as no." : "Left blank when any of them is blank, because the count would be too low."] : [])]
    : [`Yes when at least one of these is yes: ${list(names)}.`, ...(anyEmpty ? [blankIsNo ? "A blank counts as no." : "Not known when none of them is yes and at least one is blank."] : [])];
  for (const p of parts) if ("said" in p && p.said && p.said !== p.label) said.push(`${p.label}: ${p.said}.`);
  if (blankIsNo) {
    if (allEmpty) warnings.push(`${countOf(allEmpty, unit)} ${allEmpty === 1 ? "has" : "have"} nothing filled in for any of these. ${draft.kind === "count" ? "They count as 0." : "They count as no."}`);
    // Codes such as 99 Refused read as blank everywhere in Data Studio, so they cannot be told from an empty cell.
    for (const p of parts) if (p.c?.variable.missingCodes?.length) {
      const k = d.columns[p.c.index].filter((x) => x !== null && x !== "" && isMissing(p.c!.variable, x)).length;
      if (k) warnings.push(`${p.label}: ${plural(k, "answer")} marked as missing (such as Refused or Don't know) also ${k === 1 ? "counts" : "count"} as no.`);
    }
  }
  // A category shows its own answers on the card, so only yes/no columns are mentioned here.
  for (const p of parts) if (p.c?.yesNo?.unknown.length && !("finding" in p && p.finding)) warnings.push(`${p.label}: ${list(p.c.yesNo.unknown.map((x) => `"${p.c!.variable.valueLabels?.[x] ?? x}"`))} is treated as not known.`);
  const label = draft.label || `${draft.kind === "count" ? "Number of" : "Any of"}: ${names.join(", ")}`.slice(0, 250);
  const op: Operation = draft.kind === "count"
    ? { op: "compute", name: draft.name, expr, label, measure: "scale" }
    : { op: "compute", name: draft.name, expr, label, measure: "nominal", valueLabels: YES_NO };
  const reads = [...new Set(parts.flatMap((p) => p.reads))], made = run(d, op, reads);
  const t = draft.kind === "count" ? tally({ ...made.variables[0], measure: "nominal" }, made.columns[0], "Blank") : tally(made.variables[0], made.columns[0], "Not known");
  return { ok: true, built: { op, names: [draft.name], added: made, reads, said, ...t, parts: partRows, warnings, unit } };
}

// --- One column from several that hold the same thing ---------------------------------------------------------------------------------------

function buildFirst(d: Dataset, draft: Extract<Draft, { kind: "first" }>): BuildResult {
  const col = finder(d), unit = rowUnit(d), n = nRows(d);
  const cs = draft.columns.map(col);
  if (new Set(draft.columns).size !== draft.columns.length) throw new DataError("A column is listed twice.");
  if (cs.length < 2) throw new DataError("Tick at least two columns.");
  if (cs.length > 20) throw new DataError("Merge at most 20 columns at a time.");
  checkName(d, draft.name);
  const a = cs[0];
  for (const c of cs.slice(1)) {
    if (c.variable.type !== a.variable.type) throw new DataError(`${a.name} holds ${TYPE[a.variable.type]} and ${c.name} holds ${TYPE[c.variable.type]}. Make them the same type in Variables first.`);
    for (const [code, label] of Object.entries(c.variable.valueLabels ?? {})) {
      const other = a.variable.valueLabels?.[code];
      if (other !== undefined && other.trim().toLowerCase() !== label.trim().toLowerCase()) throw new DataError(`${code} means "${other}" in ${a.name} and "${label}" in ${c.name}. Recode one of them first.`);
    }
  }
  const from = cs.map(() => 0), differ: number[] = [];
  for (let i = 0; i < n; i++) {
    const vals = cs.map((c) => { const x = d.columns[c.index][i]; return isMissing(c.variable, x) ? null : String(x); });
    const k = vals.findIndex((x) => x !== null);
    if (k >= 0) from[k]++;
    if (new Set(vals.filter((x) => x !== null)).size > 1) differ.push(i);
  }
  const labels = Object.assign({}, ...cs.map((c) => c.variable.valueLabels ?? {})) as Record<string, string>;
  const op: Operation = {
    op: "compute", name: draft.name, expr: `coalesce(${cs.map((c) => ref(c.name)).join(", ")})`, label: draft.label || cs.find((c) => c.variable.label)?.variable.label, measure: a.variable.measure,
    ...(Object.keys(labels).length ? { valueLabels: labels } : {}), ...(a.variable.type === "date" ? { type: "date" as const } : {}),
  };
  const made = run(d, op, draft.columns);
  const v = made.variables[0], t: Pick<Built, "counts" | "numbers"> = v.type === "date" ? { counts: [{ label: "Filled", n: from.reduce((s, x) => s + x, 0) }, { label: "Blank", n: n - from.reduce((s, x) => s + x, 0) }] } : tally(v, made.columns[0]);
  return {
    ok: true, built: {
      op, names: [draft.name], added: made, reads: draft.columns, unit, ...t,
      said: [`Takes ${a.label}. Where it is blank, takes ${list(cs.slice(1).map((c) => c.label)).replace(/, /g, ", then ").replace(/ and /, ", then ")}.`],
      parts: cs.map((c, k) => ({ label: c.label, n: from[k], note: "" })),
      warnings: differ.length ? [`${countOf(differ.length, unit)} ${differ.length === 1 ? "has" : "have"} different values in these columns. The first one is kept.`] : [],
      rows: differ.length ? { label: `${list(draft.columns)} disagree`, rows: differ } : undefined,
    },
  };
}
const TYPE: Record<Variable["type"], string> = { numeric: "numbers", string: "text", date: "dates" };

// --- Group categories -------------------------------------------------------------------------------------------------------------------

const isOther = (s: string) => /^others?\b/i.test(s.trim());

/** The categories of a column in their own order: codes by number, otherwise as listed. */
export function valuesInOrder(c: ColumnInfo, listed: string[] = []): string[] {
  const all = c.answers.map((a) => a.value);
  if (c.variable.type === "numeric") return [...all].sort((a, b) => Number(a) - Number(b));
  const first = listed.filter((x) => all.includes(x));
  return [...new Set([...first, ...all])];
}

function buildGroup(d: Dataset, draft: Extract<Draft, { kind: "group" }>): BuildResult {
  const c = finder(d)(draft.source), unit = rowUnit(d);
  if (c.kind === "private" || c.kind === "date" || c.kind === "number" || !c.answers.length) throw new DataError(`"${draft.source}" has no categories to group.`);
  checkName(d, draft.name);
  const count = new Map(c.answers.map((a) => [a.value, a.count])), say = (x: string) => c.variable.valueLabels?.[x] ?? x;
  const merged = new Map<string, Group>();
  const placed = new Set<string>();
  for (const g of draft.groups) {
    const label = g.label.trim();
    if (!g.values.length) continue;
    if (!label) throw new DataError("Give every group a name.");
    if (label.length > 200) throw new DataError("A group's name is too long.");
    for (const x of g.values) {
      if (!count.has(x)) throw new DataError(`"${x}" is not an answer in ${draft.source}.`);
      if (placed.has(x)) throw new DataError(`"${say(x)}" is in two groups.`);
      placed.add(x);
    }
    const k = label.toLowerCase(), had = merged.get(k);
    if (had) had.values.push(...g.values); else merged.set(k, { label, values: [...g.values] });
  }
  // An answer that was not put anywhere keeps its own name.
  const own = [...count.keys()].filter((x) => !placed.has(x));
  for (const x of own) { const k = say(x).toLowerCase(), had = merged.get(k); if (had) had.values.push(x); else merged.set(k, { label: say(x), values: [x] }); }
  let groups = [...merged.values()];
  if (draft.ordered) {
    const order = valuesInOrder(c, draft.groups.flatMap((g) => g.values)), at = (x: string) => order.indexOf(x);
    groups.sort((a, b) => Math.min(...a.values.map(at)) - Math.min(...b.values.map(at)));
    for (const g of groups) {
      const ix = g.values.map(at).sort((a, b) => a - b);
      if (ix[ix.length - 1] - ix[0] !== ix.length - 1) throw new DataError(`"${g.label}" joins answers that are not next to each other (${list(ix.map((i) => say(order[i])))}). Ordered answers can only join their neighbours.`);
    }
  } else groups = [...groups.filter((g) => !isOther(g.label)), ...groups.filter((g) => isOther(g.label))];
  if (groups.length < 2) throw new DataError("Everything is in one group. Keep at least two.");
  if (groups.length === c.answers.length) throw new DataError("No answers are joined yet. Give two or more the same group.");
  const op: Operation = {
    op: "recode", source: draft.source, target: draft.name, label: draft.label || `${c.label}, grouped`.slice(0, 250), measure: draft.ordered ? "ordinal" : "nominal", otherwise: "missing",
    rules: groups.flatMap((g, k) => g.values.map((x) => ({ from: c.variable.type === "numeric" ? Number(x) : x, to: k + 1 }))),
    valueLabels: Object.fromEntries(groups.map((g, k) => [String(k + 1), g.label])),
  };
  const made = run(d, op, [draft.source]);
  const t = tally(made.variables[0], made.columns[0]);
  const alone = (g: Group) => g.values.length === 1 && say(g.values[0]) === g.label;
  const small = t.counts.filter((x) => x.label !== "Blank" && x.n < SMALL);
  return {
    ok: true, built: {
      op, names: [draft.name], added: made, reads: [draft.source], unit, ...t,
      said: [...groups.filter((g) => !alone(g)).map((g) => `${g.label}: ${list(g.values.map(say))}.`), ...(groups.some(alone) ? [`${list(groups.filter(alone).map((g) => g.label))} ${groups.filter(alone).length === 1 ? "stays" : "stay"} as they are.`.replace("stays as they are", "stays as it is")] : [])],
      warnings: small.length ? [`${list(small.map((x) => x.label))} still ${small.length === 1 ? "has" : "have"} fewer than ${SMALL} ${unit.many}.`] : [],
    },
  };
}
/** The number the quality profile calls sparse: fewer than this many rows. */
export const SMALL = 5;

// --- Formulas and other steps --------------------------------------------------------------------------------------------------------------

function buildFormula(d: Dataset, draft: Extract<Draft, { kind: "formula" }>): BuildResult {
  checkName(d, draft.name);
  const src = expandYesNo(draft.expr, d).trim();
  const tree = checkedFormula(src, d), reads = referencedVariables(tree);
  if (!reads.length) throw new DataError("The formula does not use any column.");
  const op: Operation = {
    op: "compute", name: draft.name, expr: src, label: draft.label || undefined,
    ...(draft.valueLabels ? { valueLabels: draft.valueLabels, measure: "nominal" } : draft.yesNo ? { valueLabels: YES_NO, measure: "nominal" } : {}),
  };
  const made = run(d, op, reads);
  const v = made.variables[0], col = made.columns[0];
  if (col.every((c) => c === null)) throw new DataError("Every row would come out blank, so this column would hold nothing.");
  if (draft.yesNo && !col.every((c) => c === null || c === 0 || c === 1)) throw new DataError("The result is not a yes or no for every row.");
  // A true/false formula is a yes/no column even when nobody said so.
  const yesNo = !draft.valueLabels && !draft.yesNo && v.type === "numeric" && v.measure === "nominal";
  const finalOp: Operation = yesNo ? { ...op, valueLabels: YES_NO, measure: "nominal" } : op;
  return { ok: true, built: { op: finalOp, names: [draft.name], added: yesNo ? { variables: [{ ...v, valueLabels: YES_NO }], columns: [col] } : made, reads, said: draft.said ?? [`${inWords(tree, d)}.`], ...tally(yesNo ? { ...v, valueLabels: YES_NO } : v, col), warnings: [], unit: rowUnit(d) } };
}

const num = (x: number) => String(+x.toPrecision(8));

function buildOther(d: Dataset, draft: Extract<Draft, { kind: "other" }>): BuildResult {
  const op = OperationSchema.parse(draft.op) as OtherOp;
  const c = finder(d)(op.name), unit = rowUnit(d);
  if (op.op !== "split_multi") checkName(d, op.target);
  const made = run(d, op, [op.name]);
  const first = { v: made.variables[0], col: made.columns[0] };
  if (op.op === "split_multi") {
    const yes = made.columns.map((col) => col.filter((x) => x === 1).length);
    return { ok: true, built: { op, names: made.variables.map((v) => v.name), added: made, reads: [op.name], said: [`Makes one yes/no column for each answer in ${c.label}.`], counts: [], parts: made.variables.map((v, k) => ({ label: v.label ?? v.name, n: yes[k], note: "" })), warnings: [], unit } };
  }
  const said = op.op === "bin" ? [`Puts ${c.label} into ${op.breaks.length + 1} bands: ${Object.values(first.v.valueLabels ?? {}).join("; ")}.`]
    : op.method === "z" ? [`How many standard deviations each value of ${c.label} is from its mean.`] : op.method === "center" ? [`${c.label} minus its mean.`] : [`${c.label} on a scale from 0 to 1.`];
  const t = tally(first.v, first.col);
  if (t.numbers) { t.numbers.min = Number(num(t.numbers.min)); t.numbers.median = Number(num(t.numbers.median)); t.numbers.max = Number(num(t.numbers.max)); }
  return { ok: true, built: { op, names: [op.target], added: made, reads: [op.name], said, ...t, warnings: [], unit } };
}

/** Turns a draft into its one step and counts what it makes, or says why it cannot be done. Never changes the dataset it is given. */
export function build(d: Dataset, draft: Draft): BuildResult {
  try {
    switch (draft.kind) {
      case "any": case "composite": case "count": return buildParts(d, draft);
      case "first": return buildFirst(d, draft);
      case "group": return buildGroup(d, draft);
      case "formula": return buildFormula(d, draft);
      case "other": return buildOther(d, draft);
    }
  } catch (e) {
    return { ok: false, error: e instanceof DataError ? e.message : "This step cannot be made from these columns." };
  }
}

/** The dataset with a built step's columns added, sharing the others, so a later step can be previewed on it. */
export const withBuilt = (d: Dataset, b: Built): Dataset => ({ variables: [...d.variables, ...b.added.variables], columns: [...d.columns, ...b.added.columns] });

export const draftName = (x: Draft) => (x.kind !== "other" ? x.name : x.op.op === "split_multi" ? x.op.name : x.op.target);
export const withName = (x: Draft, name: string): Draft => (x.kind !== "other" ? { ...x, name } : x.op.op === "split_multi" ? x : { ...x, op: { ...x.op, target: name } });

// --- Both eyes ----------------------------------------------------------------------------------------------------------------------------

export type EyeResult = "either" | "both" | "which" | "worse" | "better";
export const EYE_RESULTS: { id: EyeResult; label: string; kind: "yesno" | "number" }[] = [
  { id: "either", label: "Either eye", kind: "yesno" }, { id: "both", label: "Both eyes", kind: "yesno" }, { id: "which", label: "Which eye", kind: "yesno" },
  { id: "worse", label: "Worse eye", kind: "number" }, { id: "better", label: "Better eye", kind: "number" },
];
const WHICH = { "0": "None", "1": "Right only", "2": "Left only", "3": "Both" };

/** Whether a higher number is worse for this pair: as settled for the measurement, or as the person said. Null: still to be asked. */
export const worseIsHigher = (p: EyePair, said: Record<string, boolean> = {}) => said[p.stem] ?? higherIsWorse(p);

/**
 * The steps that combine right and left for every chosen pair. "Either eye" is not known when one eye is no and the other is blank,
 * and a better or worse eye needs both values. Pairs still waiting for an answer (is higher worse?) are left out.
 */
export function eyeDrafts(d: Dataset, pairs: EyePair[], results: EyeResult[], higherWorse: Record<string, boolean> = {}): Extract<Draft, { kind: "formula" }>[] {
  const info = finder(d), taken = d.variables.map((v) => v.name);
  const out: Extract<Draft, { kind: "formula" }>[] = [];
  const add = (p: EyePair, end: string, label: string, expr: string, said: string[], more: Partial<Extract<Draft, { kind: "formula" }>> = {}) => {
    const name = freeName(`${p.stem}_${end}`, taken);
    taken.push(name);
    out.push({ kind: "formula", name, label: `${p.label}: ${label}`, expr, said, ...more });
  };
  for (const p of pairs) {
    if (p.kind === "yesno") {
      const R = yesExpr(info(p.right)), L = yesExpr(info(p.left));
      if (results.includes("either")) add(p, "either", "either eye", `${R} or ${L}`, ["Yes when the right or the left eye is yes.", "Not known when one eye is no and the other is blank."], { yesNo: true });
      if (results.includes("both")) add(p, "both", "both eyes", `${R} and ${L}`, ["Yes when both eyes are yes.", "Not known when one eye is yes and the other is blank."], { yesNo: true });
      if (results.includes("which")) add(p, "which_eye", "which eye", `${R} + 2 * ${L.startsWith("(") || L.startsWith("ifelse") ? L : `(${L})`}`, ["Right only, left only, both or none.", "Not known when either eye is blank."], { valueLabels: WHICH });
    } else if (p.kind === "number") {
      const up = worseIsHigher(p, higherWorse);
      if (up === null) continue;
      const both = `(${ref(p.right)}, ${ref(p.left)})`;
      if (results.includes("worse")) add(p, "worse", "worse eye", `${up ? "max" : "min"}${both}`, [`The ${up ? "higher" : "lower"} of the two eyes.`, "Blank when either eye has no value."]);
      if (results.includes("better")) add(p, "better", "better eye", `${up ? "min" : "max"}${both}`, [`The ${up ? "lower" : "higher"} of the two eyes.`, "Blank when either eye has no value."]);
    }
  }
  return out;
}
