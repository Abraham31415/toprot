import { buildChart, type ChartSpec } from "@/lib/datastudio/chart-builder";
import { cleaningReport } from "@/lib/datastudio/cleaning-report";
import type { AnalysisResult, ChartData, TableCell } from "@/lib/datastudio/engine/common";
import { runAnalysis } from "@/lib/datastudio/engine/run";
import { applyAll } from "@/lib/datastudio/transform";
import { nRows, type Dataset } from "@/lib/datastudio/types";
import { CLEANING, RAW_FILE, rawDataset } from "./dataset";
import { once } from "./once";

// What Data Studio answers for the made-up study: its saved versions, its three planned analyses and the charts, all computed by the app's
// own engine when the site is built. No number here is typed in by hand.

export const demoRaw = once(rawDataset);

/** Each saved version of the dataset: what was done, in the app's words, and the data after it. */
export type DemoVersion = { no: number; what: string; rows: number; dataset: Dataset };
export const demoVersions = once((): DemoVersion[] => {
  let dataset = demoRaw();
  const out: DemoVersion[] = [{ no: 1, what: `Imported from ${RAW_FILE}`, rows: nRows(dataset), dataset }];
  CLEANING.forEach((steps, i) => {
    const r = applyAll(dataset, steps);
    dataset = r.dataset;
    out.push({ no: i + 2, what: r.summaries[0], rows: nRows(dataset), dataset });
  });
  return out;
});
export const demoClean = (): Dataset => demoVersions()[demoVersions().length - 1].dataset;

/** The cleaning report Data Studio writes for the methods section, as paragraphs. */
export const demoCleaningReport = once(() => cleaningReport(
  demoVersions().map((v, i) => ({ version_no: v.no, change_description: v.what, n_rows: v.rows, n_cols: v.dataset.variables.length, operations: i ? CLEANING[i - 1] : [] })),
  demoClean(),
));

const run = (method: string, params: Record<string, unknown>) => once((): AnalysisResult => runAnalysis(method, params, demoClean()).result);

/** One result for each specific objective of the study. */
export const demoResults = {
  prevalence: run("frequencies", { variables: ["myopia"] }),
  sexes: run("ttest_ind", { outcome: "refractive_error", group: "sex" }),
  factors: run("logistic_regression", { outcome: "myopia", event: "1", predictors: ["age", "sex", "time_outdoors", "close_work", "parent_myopia"] }),
};

/** The first result as it was before the rows entered twice were taken out, and the number of rows then. */
export const demoEarlier = once(() => {
  const dataset = applyAll(demoRaw(), CLEANING.slice(1).flat()).dataset;
  return { rows: nRows(dataset), result: runAnalysis("frequencies", { variables: ["myopia"] }, dataset).result };
});

export const demoChart = (spec: ChartSpec): ChartData => buildChart(spec, demoClean());

/** A result's table by name, with its cells read by column. */
export function tableOf(result: AnalysisResult, title: RegExp) {
  const table = result.tables.find((t) => title.test(t.title));
  if (!table) throw new Error(`No table called ${title} in ${result.title}`);
  const at = (column: string) => { const i = table.columns.indexOf(column); if (i < 0) throw new Error(`No column ${column} in ${table.title}`); return i; };
  return { ...table, cell: (row: TableCell[], column: string) => row[at(column)], num: (row: TableCell[], column: string) => row[at(column)] as number };
}

/** A line of the regression table, with the variable's own label in place of its short name. */
export type OddsRow = { label: string; or: number; lo: number; hi: number; p: number };
export const demoOdds = once((): OddsRow[] => {
  const t = tableOf(demoResults.factors(), /^Coefficients and odds ratios/), variables = demoClean().variables;
  return t.rows.filter((r) => r[0] !== "(Intercept)").map((r) => {
    const [name, level] = String(r[0]).split(": "), label = variables.find((v) => v.name === name)!.label ?? name;
    return { label: !level || level.startsWith("Yes ") ? label : `${label}: ${level}`, or: t.num(r, "Odds ratio"), lo: t.num(r, "95% CI lower"), hi: t.num(r, "95% CI upper"), p: t.num(r, "p") };
  });
});
