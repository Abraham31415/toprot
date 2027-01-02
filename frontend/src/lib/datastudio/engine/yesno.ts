// Counts for several yes/no variables at once (findings, diagnoses, symptoms), overall and by a group. Shared by the "Several yes/no
// variables in one table" analysis and the chart of the percentage with each, so the table and the figure always show the same numbers.

import { colIndex, isMissing, type Dataset } from "../types";
import { yesNoOf } from "../prepare/columns";
import { AnalysisError, completeRows, groupRows, levelLabel, levels } from "./common";

export type YesCount = { yes: number; n: number };
export type YesRow = { name: string; label: string; counted: string; all: YesCount; groups: YesCount[] };
export const MAX_YES_GROUPS = 12;

/**
 * One row for each yes/no variable: how many have it among those with an answer recorded, overall and in each group of `by`. An answer
 * marked as unknown ("not sure") is left out of n. `want` names the answer to count for a variable that is not written as yes or no.
 */
export function yesNoRows(d: Dataset, list: string[], by?: string, want: Record<string, string> = {}): { base: number[]; groups: { level: string; rows: number[] }[]; rows: YesRow[] } {
  if (by && list.includes(by)) throw new AnalysisError(`"${by}" splits the table, so it cannot also be a row of it.`);
  const base = completeRows(d, by ? [by] : []), groups = by ? groupRows(d, colIndex(d, by), base) : [];
  if (groups.length > MAX_YES_GROUPS) throw new AnalysisError(`${by} has ${groups.length} categories; the table is readable with at most ${MAX_YES_GROUPS} groups.`);
  const rows = list.map((name) => {
    const j = colIndex(d, name), v = d.variables[j], present = (rs: number[]) => rs.filter((i) => !isMissing(v, d.columns[j][i]));
    const lv = levels(d, j, present(base)), yn = yesNoOf(v, lv.map((value) => ({ value })));
    let yes = want[name] !== undefined ? [want[name]] : yn?.yes ?? null;
    // Only "no" answers in the column: nobody has it, which is a result.
    if (!yes && !lv.length) yes = [];
    if (!yes) throw new AnalysisError(`"${v.label || name}" is not a yes/no variable. Choose which of its answers to count, or leave it out.`);
    const unknown = new Set(want[name] !== undefined ? [] : yn?.unknown ?? []);
    const count = (rs: number[]) => { const k = present(rs).map((i) => String(d.columns[j][i])).filter((x) => !unknown.has(x)); return { yes: k.filter((x) => yes!.includes(x)).length, n: k.length }; };
    return { name, label: v.label?.trim() || name, counted: yes.map((x) => levelLabel(v, x)).join(", ") || "Yes", all: count(base), groups: groups.map((g) => count(g.rows)) };
  });
  return { base, groups, rows };
}
