// What "Prepare with AI" finds without AI: checks that dates are in order, how the dataset compares with the protocol, and the few
// things worth doing first. The findings come from the quality profile and the suggested checks, so there is one list of problems,
// not two. Fixed rules, no credits. Pure, for tests.

import { runCheck, suggestedChecks, type CheckResult, type CheckRule, type SkipRule } from "../checks";
import { suggestMappings } from "../mapping";
import { profileDataset } from "../profile";
import type { ProtocolVar } from "../protocol-vars";
import type { Dataset } from "../types";
import { countOf, describeColumns, ref, rowUnit, words, type ColumnInfo } from "./columns";
import { eyePairs } from "./eyes";
import type { Definition } from "@/lib/protocol/front-matter";
import type { ObjectiveOption } from "@/lib/protocol/objective-links";
import type { PlannedItem } from "../planned";
import { definitionFor, methodName, readiness, type Roles } from "./ready";
import type { TaskId } from "./tasks";

/** The usual order of dates in a patient's care. Two dates on the same step are not compared. */
const STEPS: { at: number; words: string[] }[] = [
  { at: 0, words: ["birth", "dob", "born", "birthdate"] }, { at: 1, words: ["onset"] }, { at: 2, words: ["admission", "admitted", "enrolment", "enrollment", "enrolled", "recruitment", "recruited", "baseline", "presentation"] },
  { at: 3, words: ["surgery", "operation", "procedure", "operated"] }, { at: 4, words: ["discharge", "discharged"] }, { at: 5, words: ["followup", "follow"] }, { at: 6, words: ["death", "died", "dod"] },
];

/** Checks that dates whose names say their place (admission, surgery, discharge, death) come in that order. */
export function dateOrderChecks(d: Dataset): CheckRule[] {
  const dates = d.variables.filter((v) => v.type === "date").flatMap((v) => {
    const w = words(`${v.name} ${v.label ?? ""}`), steps = STEPS.filter((s) => s.words.some((x) => w.includes(x)));
    return steps.length === 1 ? [{ v, at: steps[0].at }] : [];
  }).sort((a, b) => a.at - b.at);
  const out: CheckRule[] = [];
  for (const a of dates) for (const b of dates) {
    if (b.at > a.at) out.push({ id: `dates:${a.v.name}:${b.v.name}`, name: `${b.v.label || b.v.name} is not before ${a.v.label || a.v.name}`, expr: `days_between(${ref(a.v.name)}, ${ref(b.v.name)}) >= 0`, source: "user" });
  }
  return out.slice(0, 12);
}

const squash = (s: string) => s.replace(/\s+/g, "");
/** The checks fixed rules can suggest that are not saved yet: valid ranges, the form's skip logic and dates in order. */
export function ruleChecks(d: Dataset, skips: SkipRule[], saved: CheckRule[]): CheckResult[] {
  const have = new Set(saved.map((r) => squash(r.expr)));
  return [...suggestedChecks(d, skips, saved), ...dateOrderChecks(d).filter((r) => !have.has(squash(r.expr)))].map((r) => runCheck(d, r));
}

// --- The dataset against the protocol ---------------------------------------------------------------------------------------------------

export type ProtocolMatch = {
  found: { variable: ProtocolVar; column: string; /** Linked by a person, or only the same name. */ linked: boolean; /** Why its type does not fit, if it does not. */ note: string | null }[];
  missing: { variable: ProtocolVar; elsewhere: string | null }[];
  extra: string[];
};

const KIND_SAID: Record<ColumnInfo["kind"], string> = {
  yesno: "yes or no", number: "numbers", category: "categories", date: "dates", acuity: "visual acuity as text", two_codes: "the codes 1 and 2", private: "text", empty: "nothing",
};
/** Whether a column can hold what the protocol says the variable is. Only clear mismatches are named. */
function typeNote(v: ProtocolVar, c: ColumnInfo): string | null {
  const says = (what: string) => `The protocol says ${what}, and the column holds ${c.kind === "private" && c.variable.type !== "string" ? TYPE_SAID[c.variable.type] : KIND_SAID[c.kind]}.`;
  if (c.kind === "empty") return "The column is empty.";
  if (v.type === "continuous" && c.variable.type !== "numeric") return says("a measurement");
  if (v.type === "continuous" && (c.kind === "yesno" || c.kind === "category")) return says("a measurement");
  if (v.type === "binary" && c.kind !== "yesno" && c.distinct > 2) return `The protocol says two answers, and the column has ${c.distinct}.`;
  if (v.type === "date" && c.variable.type !== "date") return says("a date");
  return null;
}
const TYPE_SAID = { numeric: "numbers", string: "text", date: "dates" } as const;

export function compareProtocol(d: Dataset, vars: ProtocolVar[], links: { slug: string; column: string }[], elsewhere: Record<string, string> = {}): ProtocolMatch {
  const info = new Map(describeColumns(d).map((c) => [c.name, c]));
  const linked = new Map(links.filter((l) => info.has(l.column)).map((l) => [l.slug, l.column]));
  const same = suggestMappings(vars.map((v) => ({ slug: v.slug, name: v.name, type: v.type, role: v.role })), [{ id: "here", name: "", columns: d.variables.map((v) => ({ name: v.name, type: v.type })) }]);
  const found: ProtocolMatch["found"] = [], missing: ProtocolMatch["missing"] = [];
  for (const v of vars) {
    const column = linked.get(v.slug) ?? (elsewhere[v.slug] ? undefined : same.get(v.slug)?.column);
    if (column) found.push({ variable: v, column, linked: linked.has(v.slug), note: typeNote(v, info.get(column)!) });
    else missing.push({ variable: v, elsewhere: elsewhere[v.slug] ?? null });
  }
  const used = new Set(found.map((f) => f.column));
  return { found, missing, extra: d.variables.map((v) => v.name).filter((n) => !used.has(n)) };
}

// --- Found in your data -----------------------------------------------------------------------------------------------------------------

export type Finding = {
  id: string; text: string; task: TaskId; /** What goes into the box. */ fill: string;
  /** The column the task is about, when it is one. */
  column?: string;
  /** Fixed rules already have the answer, so it uses no AI credits. */
  free?: boolean;
};
export type FoundInput = {
  dataset: Dataset; skips: SkipRule[]; saved: CheckRule[];
  protocol?: { vars: ProtocolVar[]; links: { slug: string; column: string }[]; elsewhere: Record<string, string>; definitions?: Definition[] } | null;
  /** The protocol's planned analyses and objectives, to say whether each is ready. */
  plan?: { items: PlannedItem[]; objectives: ObjectiveOption[]; roles: Roles | null } | null;
};

/** Whether a definition sets groups or cut-offs: it has a number, or speaks of groups, categories or levels. */
const SETS_GROUPS = /\d|\b(group|groups|grouped|categor\w*|band\w*|class\w*|grade\w*|level\w*|mild|moderate|severe|normal|low|high)\b/i;

/** Numbers that are really codes: a few whole numbers and no labels saying what they mean. */
export function unlabelledCodes(d: Dataset): ColumnInfo[] {
  return describeColumns(d).filter((c) => c.kind !== "private" && c.variable.type === "numeric" && c.variable.measure !== "scale" && !Object.keys(c.variable.valueLabels ?? {}).length
    && c.distinct >= 2 && c.distinct <= 12 && c.answers.every((a) => /^-?\d+$/.test(a.value)));
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

/** At most three things worth doing, most useful first. */
export function findings({ dataset: d, skips, saved, protocol, plan }: FoundInput, fills: (t: TaskId, column?: string) => string): Finding[] {
  const out: Finding[] = [];
  const info = describeColumns(d), unit = rowUnit(d);
  if (!d.variables.length || !info.some((c) => c.filled)) return out;
  const add = (task: TaskId, text: string, column?: string) => out.push({ id: `${task}:${column ?? ""}`, task, text, column, fill: fills(task, column) });

  if (plan?.items.length) {
    const open = readiness(d, plan.items, plan.objectives, plan.roles, protocol?.definitions ?? [], {}).flatMap((o) => o.items.map((i) => ({ i, o })).filter((x) => x.i.state === "fix"));
    if (open.length) out.push({ id: "ready:", task: "ready", free: true, fill: fills("ready"), text: open.length === 1 ? `One planned analysis is not ready yet: ${methodName(open[0].i.methodLabel)} for ${open[0].o.title.split(":")[0]}.` : `${open.length} planned analyses are not ready yet, such as ${methodName(open[0].i.methodLabel)} for ${open[0].o.title.split(":")[0]}.` });
  }
  if (unit.eyeRows) add("eyes", "Each eye has its own row. To combine right and left, give each patient one row first.");
  const pairs = eyePairs(d).filter((p) => p.kind === "yesno" || p.kind === "number");
  if (pairs.length) add("eyes", pairs.length === 1 ? `${pairs[0].label} is recorded for the right and the left eye. Combine them.` : `${pairs.length} things are recorded for the right and the left eye, such as ${pairs[0].label}. Combine them.`);

  const broken = ruleChecks(d, skips, saved).filter((r) => !r.error && r.failing.length);
  if (broken.length) {
    const rows = new Set(broken.flatMap((b) => b.failing)).size, few = rows === 1 ? "breaks" : "break";
    out.push({ id: "checks:", task: "checks", free: true, fill: "Show the rows that break a check", text: broken.length === 1 ? `${countOf(rows, unit)} ${few} a check: ${broken[0].rule.name}.` : `${countOf(rows, unit)} ${few} a check, such as ${broken[0].rule.name}.` });
  }

  // Small categories, as the quality profile counts them.
  const cats = info.filter((c) => c.kind === "category" && c.distinct > 3).slice(0, 80);
  if (cats.length) {
    const p = profileDataset({ variables: cats.map((c) => c.variable), columns: cats.map((c) => d.columns[c.index]) });
    const small = p.variables.map((v) => ({ v, n: (v.categories ?? []).filter((x) => x.count < 5).length })).filter((x) => x.n >= 2).sort((a, b) => b.n - a.n)[0];
    if (small) add("group", `${small.v.label ?? small.v.name} has ${small.n} answers with fewer than 5 ${unit.many} each. Group them.`, small.v.name);
  }

  if (protocol?.vars.length) {
    const m = compareProtocol(d, protocol.vars, protocol.links, protocol.elsewhere);
    const gone = m.missing.filter((x) => !x.elsewhere);
    // Nothing in common means this dataset is for something else, not that every variable was forgotten.
    if (gone.length && m.found.length) add("protocol", `${plural(gone.length, "protocol variable")} ${gone.length === 1 ? "has" : "have"} no column here, such as ${gone[0].variable.name}.`);
  }

  // An operational definition that sets groups for a column here.
  const defs = (protocol?.definitions ?? []).filter((x) => SETS_GROUPS.test(x.definition));
  if (defs.length) {
    const names = (c: ColumnInfo) => [c.name, c.label, ...(protocol?.vars.filter((v) => protocol.links.some((l) => l.slug === v.slug && l.column === c.name)).map((v) => v.name) ?? [])];
    const hit = info.filter((c) => c.kind === "number" || c.kind === "category").map((c) => ({ c, def: definitionFor(names(c), defs) })).find((x) => x.def);
    if (hit) add("definitions", `Your protocol defines ${hit.def!.term.trim()}. Make those groups from ${hit.c.label}.`, hit.c.name);
  }

  const codes = unlabelledCodes(d);
  if (codes.length >= 2) out.push({ id: "codes:", task: "codes", free: true, fill: fills("codes"), text: `${codes.length} columns hold codes with no labels, such as ${codes[0].label}. Label them from your questionnaire.` });

  const inPairs = new Set(eyePairs(d).flatMap((p) => [p.right, p.left]));
  const yn = info.filter((c) => c.kind === "yesno" && !inPairs.has(c.name));
  if (yn.length >= 4) add("any", `${yn.length} columns are yes or no. Make one column from several of them.`);
  return out.slice(0, 3);
}
