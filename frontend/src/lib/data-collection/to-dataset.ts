import { DONT_KNOW, REFUSED, questionVariables, type Question } from "@/lib/builders/questionnaire";
import type { Cell, Dataset, Measure, VarType, Variable } from "@/lib/datastudio/types";

// Responses to a Data Studio dataset (reorganisation plan, PR 23). One row per response, one column per questionnaire variable (the
// codebook's columns), with the codebook carried as variable labels, value labels, ranges and missing codes. Pure, for tests.

export type ResponseRow = { record_number: number; created_at: string; source: string; answers: Record<string, unknown>; questionnaire_version_id?: string | null };

const SCALE_TYPES = new Set(["integer", "number"]);

/** The code stored for a question its skip logic left out, so "Not applicable" stays apart from Don't know, Refused and blank. */
export const NOT_APPLICABLE: [string, string] = ["97", "Not applicable"];

/** Where a question's skip logic points: the variable that holds the answer it waits for, and that answer's code (1 for a multi option). */
function askedWhen(q: Question, byId: Map<string, Question>): { parent: string; value: string } | null {
  if (!q.showIf) return null;
  const src = byId.get(q.showIf.id);
  if (!src) return null;
  const code = src.choices.find(([, o]) => o === q.showIf!.value)?.[0];
  if (code === undefined) return null;
  return src.type === "multi" ? { parent: `${src.variable}_${code}`, value: "1" } : { parent: src.variable, value: code };
}

/** The skip patterns of a questionnaire as checks on its dataset: each question's variable and the answer that asks it. */
export function skipChecks(qs: Question[]): { child: string; parent: string; value: string; childText: string; parentText: string }[] {
  const byId = new Map(qs.map((q) => [q.id, q]));
  const out: { child: string; parent: string; value: string; childText: string; parentText: string }[] = [];
  for (const q of qs) {
    const w = askedWhen(q, byId);
    if (!w || q.type === "note" || q.type === "gps") continue;
    const src = byId.get(q.showIf!.id)!;
    for (const v of questionVariables(q)) out.push({ child: v.variable, parent: w.parent, value: w.value, childText: `Q${q.n}`, parentText: `Q${src.n}` });
  }
  return out;
}

/** The Data Studio variable for one questionnaire variable. */
function variableFor(v: ReturnType<typeof questionVariables>[number]): Variable {
  const q = v.question;
  const coded = v.codes.length > 0;
  const type: VarType = q.type === "date" && !v.option ? "date" : coded || (SCALE_TYPES.has(q.type) && !v.variable.endsWith("_other")) || q.type === "gps" ? "numeric" : "string";
  const measure: Measure = type !== "numeric" ? "nominal" : coded ? (q.type === "scale" && !v.option ? "ordinal" : "nominal") : "scale";
  const out: Variable = { name: v.variable, label: v.label.slice(0, 300), type, measure, role: "none" };
  if (coded) out.valueLabels = Object.fromEntries(v.codes);
  // Don't know and Refused are answers, but not values to analyse: they are kept and treated as missing.
  if (coded && !v.option) {
    const missing = v.codes.filter(([c]) => c === DONT_KNOW[0] || c === REFUSED[0]).map(([c]) => Number(c));
    // A question asked only after a given answer records "Not applicable" when it was skipped (unless 97 is one of its own answers).
    if (q.showIf && !v.codes.some(([c]) => c === NOT_APPLICABLE[0])) { out.valueLabels = { ...out.valueLabels, [NOT_APPLICABLE[0]]: NOT_APPLICABLE[1] }; missing.push(Number(NOT_APPLICABLE[0])); }
    if (missing.length) out.missingCodes = missing;
  }
  if (SCALE_TYPES.has(q.type) && !v.variable.endsWith("_other")) {
    if (q.min !== null) out.validMin = q.min;
    if (q.max !== null) out.validMax = q.max;
  }
  return out;
}

/** A stored text value as a cell of its variable's type. */
function cellOf(value: unknown, type: VarType): Cell {
  if (value === undefined || value === null || value === "") return null;
  const s = String(value);
  if (type === "numeric") { const n = Number(s); return Number.isFinite(n) ? n : null; }
  return s;
}

/**
 * The dataset: record_id, entered_on and source first, then the questionnaire's columns in order. Values stored by an older version
 * of the questionnaire under a name this version no longer has are kept as extra text columns at the end, so nothing is lost.
 */
export function responsesToDataset(qs: Question[], rows: ResponseRow[]): { dataset: Dataset; extraColumns: string[] } {
  const vars = qs.flatMap(questionVariables).filter((v) => v.question.type !== "gps");
  const variables: Variable[] = [
    { name: "record_id", label: "Record number", type: "numeric", measure: "nominal", role: "id" },
    { name: "entered_on", label: "Date the response was entered", type: "date", measure: "scale", role: "none" },
    { name: "source", label: "How the response was collected", type: "string", measure: "nominal", role: "none", valueLabels: { team: "Entered by the team", public: "Public link" } },
    ...vars.map(variableFor),
  ];
  const known = new Set(variables.map((v) => v.name));
  const extraColumns = [...new Set(rows.flatMap((r) => Object.keys(r.answers ?? {})))].filter((k) => !known.has(k)).sort();
  for (const k of extraColumns) variables.push({ name: k, label: "From an earlier version of the questionnaire", type: "string", measure: "nominal", role: "none" });
  const sorted = [...rows].sort((a, b) => a.record_number - b.record_number);
  // Skipped questions: a blank answer where the question that asks it was answered otherwise is "Not applicable", not missing by chance.
  const byId = new Map(qs.map((q) => [q.id, q]));
  const skipOf = new Map<string, { parent: string; value: string }>();
  for (const qv of vars) { const w = askedWhen(qv.question, byId); if (w && !qv.option && variables.find((x) => x.name === qv.variable)?.missingCodes?.includes(Number(NOT_APPLICABLE[0]))) skipOf.set(qv.variable, w); }
  const columns: Cell[][] = variables.map((v) => sorted.map((r) => {
    if (v.name === "record_id") return r.record_number;
    if (v.name === "entered_on") return r.created_at.slice(0, 10);
    if (v.name === "source") return r.source;
    const cell = cellOf(r.answers?.[v.name], v.type);
    const w = skipOf.get(v.name);
    if (cell === null && w) {
      const parent = r.answers?.[w.parent];
      if (parent !== undefined && parent !== null && parent !== "" && String(parent) !== w.value) return v.type === "numeric" ? Number(NOT_APPLICABLE[0]) : NOT_APPLICABLE[0];
    }
    return cell;
  }));
  return { dataset: { variables, columns }, extraColumns };
}
