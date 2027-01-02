// AI chooses a chart; ToProt draws it. "Describe your chart" in the Visualization Studio and the figures in Analyse with AI's plan both
// come back as a chart type, the columns it uses and a one-line reason. Each is turned into an ordinary ChartSpec and drawn once from
// the data with the same code the Studio uses, so a column that is not there, or has the wrong kind of values, is refused with the
// reason. AI never draws a chart or computes a value. Pure, for tests.

import { z } from "zod";
import { buildChart, CHART_KINDS, type ChartKind, type ChartSpec } from "./chart-builder";
import { describeColumns, words, type ColumnInfo } from "./prepare/columns";
import { columnLine, oneLine } from "./prepare/send";
import { columnsNamed } from "./prepare/tasks";
import { DataError, type Dataset } from "./types";

const KINDS = CHART_KINDS.map((c) => c.kind) as [ChartKind, ...ChartKind[]];

/** One chart as AI returns it. Every field is always present; unused ones are "" or [] or false. */
export const ChartItemSchema = z.object({
  kind: z.enum(KINDS),
  x: z.string(), y: z.string(), group: z.string(), variables: z.array(z.string()),
  stat: z.enum(["count", "percent", "mean", ""]), fit: z.boolean(),
  display: z.enum(["dots", "bars", "heatmap", ""]),
  reason: z.string(),
});
export type RawChart = z.infer<typeof ChartItemSchema>;

export const ChartSuggestionSchema = z.object({ chart: ChartItemSchema, message: z.string() });

/** The chart's kind in words, for lists: "Box plot". */
export const chartLabel = (kind: ChartKind) => CHART_KINDS.find((c) => c.kind === kind)?.label.replace(/\s*\(.*\)$/, "") ?? kind;

/** What the charts need, one line each, for the instructions. */
export const chartLines = () => CHART_KINDS.map((c) => `- ${c.kind}: ${c.label}. Needs ${c.needs}.`).join("\n");

const one = (s: string, max: number) => s.replace(/\s+/g, " ").trim().slice(0, max);

/** The chart AI chose as the Studio's own settings, drawn once to check it. Throws DataError with the reason when it cannot be drawn. */
export function toChartSpec(raw: RawChart, d: Dataset): ChartSpec {
  const have = new Set(d.variables.map((v) => v.name));
  const col = (name: string) => { const n = name.trim(); if (!n) return undefined; if (!have.has(n)) throw new DataError(`There is no column called "${one(n, 64)}".`); return n; };
  const spec: ChartSpec = { kind: raw.kind };
  // Each kind reads the fields the Studio's form shows for it, and only those.
  switch (raw.kind) {
    case "histogram": case "qq": spec.x = col(raw.x); break;
    case "bar": spec.x = col(raw.x); spec.group = col(raw.group); spec.stat = raw.stat || "count"; if (spec.stat === "mean") spec.y = col(raw.y); break;
    case "box": case "means": spec.y = col(raw.y); spec.group = col(raw.group); break;
    case "scatter": spec.x = col(raw.x); spec.y = col(raw.y); spec.fit = raw.fit; break;
    case "heatmap": spec.variables = [...new Set(raw.variables.map((v) => col(v)).filter((v): v is string => !!v))]; break;
    case "yesno": spec.variables = [...new Set(raw.variables.map((v) => col(v)).filter((v): v is string => !!v))]; spec.group = col(raw.group); spec.display = raw.display || "dots"; break;
  }
  buildChart(spec, d);
  return spec;
}

/** A checked chart with its reason, or why it was left out. */
export function readChart(raw: RawChart, d: Dataset): { ok: true; spec: ChartSpec; reason: string } | { ok: false; error: string } {
  try { return { ok: true, spec: toChartSpec(raw, d), reason: one(raw.reason, 300) }; } catch (e) {
    if (e instanceof DataError) return { ok: false, error: `${chartLabel(raw.kind)}: ${e.message}` };
    throw e;
  }
}

export const MAX_CHART_REQUEST = 400;
const MAX_COLUMN_CHARS = 12_000;

/**
 * What "Describe your chart" sends: the request and the columns (names, labels, types, ranges and counts, never a row or an answer),
 * the ones the request names or means first. Private columns are left out whole.
 */
export function chartText(d: Dataset, request: string): { text: string; columns: string[]; private: number; more: number } {
  const all = describeColumns(d), open = all.filter((c) => c.kind !== "private" && c.kind !== "empty");
  const named = new Set(columnsNamed(request, d)), asked = new Set(words(request).filter((w) => w.length > 2));
  const score = (c: ColumnInfo) => (named.has(c.name) ? 50 : 0) + words(`${c.name} ${c.label}`).filter((w) => asked.has(w)).length * 5;
  const ranked = [...open].sort((a, b) => score(b) - score(a) || a.index - b.index);
  const chosen: ColumnInfo[] = [], names: string[] = [];
  let used = 0;
  for (const c of ranked) {
    const l = columnLine(c).length + 1;
    if (!names.length && used + l <= MAX_COLUMN_CHARS) { used += l; chosen.push(c); } else if (used + c.name.length + 2 <= MAX_COLUMN_CHARS + 2_000) { used += c.name.length + 2; names.push(c.name); }
  }
  chosen.sort((a, b) => a.index - b.index);
  const parts = [`REQUEST: ${oneLine(request, MAX_CHART_REQUEST)}`, `COLUMNS (${chosen.length} of ${d.variables.length}):\n${chosen.map((c) => columnLine(c)).join("\n")}`];
  if (names.length) parts.push(`MORE COLUMNS (names only):\n${names.join(", ")}`);
  return { text: parts.join("\n\n"), columns: chosen.map((c) => c.name), private: all.length - open.length, more: open.length - chosen.length - names.length };
}

/** How to pick the chart that fits, shared by "Describe your chart" and the figures in Analyse with AI. */
export const CHART_FIT = `- Pick the chart type that fits the question and the kinds of columns, never a weaker one: every request for a chart gets the best-fitting chart from the list. Never answer that a chart can show only one variable at a time when one chart here shows them all.
- A measurement by groups: box (or means for means with 95% confidence intervals). The distribution of one measurement: histogram. Two measurements: scatter, with fit true when a trend line helps. One category variable, or one by a group: bar, with stat "percent" to compare groups of different sizes, or "count". Many measurements against each other: heatmap with them in variables.
- Several yes/no variables (findings, diagnoses, symptoms, signs), overall or by a group: yesno with all of them in variables and the group in group. display "dots" (dots with 95% CIs, the default), "bars", or "heatmap" when there are many variables and many groups.
- Fill only the fields the chart uses: x (histogram, qq, scatter X axis, bar categories), y (box, means, scatter Y axis, bar mean), group (bar, box, means, yesno), variables (heatmap, yesno), stat (bar), fit (scatter), display (yesno). Leave the others as "", [] or false.`;

export const CHART_SYSTEM = `You choose a chart for a health researcher in ToProt's Visualization Studio. You never see the rows and never draw or calculate anything: you pick the chart type and the columns, and ToProt draws the chart from the data, checks it, and the researcher adjusts it.

Charts you may use (kind: name. what it needs):
${chartLines()}

Rules:
- Pick the one chart that best shows what REQUEST describes, with the columns it names or means. Use only column names listed under COLUMNS, copied exactly.
${CHART_FIT}
- reason: one plain sentence saying why this chart fits. Never state a number from the data.
- message: "" unless the request cannot be shown with these columns; then say in one plain sentence which chart would fit and still return the closest chart.`;
