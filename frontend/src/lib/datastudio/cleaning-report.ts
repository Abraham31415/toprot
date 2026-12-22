// A plain cleaning report for the methods chapter (Data Studio follow-up, cleaning PR): where the data came from, what the saved
// steps did to rows and values, and how much is missing in the final version. Written from the version history and the current
// data only, so every sentence can be traced to a saved step. Pure, for tests.

import { missingReasons } from "./missing";
import type { Operation } from "./transform";
import { isMissing, nRows, type Dataset } from "./types";

export type ReportVersion = { version_no: number; change_description: string; n_rows: number; n_cols: number; operations: Operation[] };

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
const list = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const uniq = (xs: string[]) => [...new Set(xs)];

/** The report as short paragraphs. `versions` in any order; the first version is where the data came from. */
export function cleaningReport(versions: ReportVersion[], current: Dataset, opts: { datasetName?: string } = {}): string[] {
  const vs = [...versions].sort((a, b) => a.version_no - b.version_no);
  if (!vs.length) return [];
  const first = vs[0], last = vs[vs.length - 1];
  const out: string[] = [];
  const origin = first.change_description.replace(/\.$/, "");
  out.push(`${opts.datasetName ? `The dataset "${opts.datasetName}" was` : "The data were"} first saved with ${plural(first.n_rows, "row")} and ${plural(first.n_cols, "variable")} (${origin.charAt(0).toLowerCase()}${origin.slice(1)}). Cleaning was done in ToProt Data Studio and saved in ${plural(vs.length, "version")}, each recorded with its steps.`);

  const ops = vs.flatMap((v) => v.operations);
  const filters = ops.filter((o): o is Extract<Operation, { op: "filter_rows" }> => o.op === "filter_rows").map((o) => o.expr);
  const dupes = ops.filter((o) => o.op === "drop_duplicates").length;
  const dropMissing = uniq(ops.flatMap((o) => (o.op === "drop_missing" ? o.names : [])));
  const deleted = ops.reduce((s, o) => s + (o.op === "delete_rows" ? o.rows.length : 0), 0);
  const merges = vs.filter((v) => /^(Merged|Appended) /.test(v.change_description)).map((v) => v.change_description.replace(/\..*$/, "").toLowerCase());
  const rowSteps = [
    ...filters.map((e) => `kept only rows where ${e}`),
    ...(dupes ? ["removed duplicate rows"] : []),
    ...(dropMissing.length ? [`removed rows with missing ${list(dropMissing)}`] : []),
    ...(deleted ? [`deleted ${plural(deleted, "row")} by hand`] : []),
    ...merges,
  ];
  if (rowSteps.length || last.n_rows !== first.n_rows) {
    const change = last.n_rows < first.n_rows ? `${plural(first.n_rows - last.n_rows, "row")} fewer` : last.n_rows > first.n_rows ? `${plural(last.n_rows - first.n_rows, "row")} more` : "the same number of rows";
    out.push(`${rowSteps.length ? `The steps ${list(rowSteps)}, ` : "Row changes "}leaving ${plural(last.n_rows, "row")} (${change} than at the start).`);
  }

  const edits = ops.reduce((s, o) => s + (o.op === "set_cells" ? o.edits.length : 0), 0);
  const replaced = ops.filter((o) => o.op === "replace").length;
  const recoded = uniq(ops.flatMap((o) => (o.op === "recode" ? [o.target] : [])));
  const computed = uniq(ops.flatMap((o) => (o.op === "compute" ? [o.name] : o.op === "bin" || o.op === "standardize" || o.op === "math" ? [o.target] : [])));
  const split = uniq(ops.flatMap((o) => (o.op === "split_multi" ? [o.name] : [])));
  const renamed = ops.filter((o) => o.op === "rename").length;
  const valueSteps = [
    ...(edits ? [`${plural(edits, "value")} corrected by hand`] : []),
    ...(replaced ? [`${plural(replaced, "find-and-replace step")}`] : []),
    ...(recoded.length ? [`${list(recoded)} recoded`] : []),
    ...(computed.length ? [`new variables derived: ${list(computed)}`] : []),
    ...(split.length ? [`answers with several choices in ${list(split)} split into yes/no variables`] : []),
    ...(renamed ? [`${plural(renamed, "variable")} renamed`] : []),
  ];
  if (valueSteps.length) out.push(`Values: ${list(valueSteps)}.`);

  const imputed = ops.filter((o): o is Extract<Operation, { op: "impute" }> => o.op === "impute");
  if (imputed.length) {
    const parts = uniq(imputed.map((o) => {
      const flag = current.variables.findIndex((v) => v.name === `${o.name}_imputed`.slice(0, 64));
      const k = flag >= 0 ? current.columns[flag].filter((c) => c === 1).length : null;
      const how = o.method === "constant" ? "a fixed value" : `the ${o.method === "mode" ? "most common value" : o.method}${o.by ? ` within each ${o.by} group` : ""}`;
      return `${k !== null ? `${plural(k, "missing value")} in ${o.name}` : `missing values in ${o.name}`} were filled with ${how}`;
    }));
    out.push(`${list(parts).replace(/^./, (c) => c.toUpperCase())}, and flagged in an _imputed variable. Single imputation understates uncertainty, so this should be named as a limitation.`);
  }

  const n = nRows(current);
  const complete = Array.from({ length: n }, (_, i) => current.variables.every((v, j) => !isMissing(v, current.columns[j][i]))).filter(Boolean).length;
  const heavy = current.variables.map((v, j) => ({ v, reasons: missingReasons(v, current.columns[j]) }))
    .map((x) => ({ ...x, total: x.reasons.reduce((s, r) => s + r.count, 0) })).filter((x) => n && x.total / n > 0.05)
    .sort((a, b) => b.total - a.total).slice(0, 8);
  let missing = `The final dataset has ${plural(n, "row")} and ${plural(current.variables.length, "variable")}; ${plural(complete, "row")} (${n ? ((100 * complete) / n).toFixed(0) : 0}%) have no missing value.`;
  if (heavy.length) missing += ` More than 5% is missing in ${list(heavy.map((x) => `${x.v.name} (${((100 * x.total) / n).toFixed(0)}%: ${x.reasons.map((r) => `${r.reason.toLowerCase()} ${r.count}`).join(", ")})`))}.`;
  else missing += " No variable has more than 5% missing.";
  missing += " Unless stated otherwise, analyses used complete cases.";
  out.push(missing);
  return out;
}
