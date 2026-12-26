import type { Field, Calculator } from "./types";

export const fmt = (x: number, d = 3): string => {
  if (!Number.isFinite(x)) return "undefined";
  if (x !== 0 && (Math.abs(x) >= 1e7 || Math.abs(x) < 1e-4)) return x.toExponential(2);
  return String(Number(x.toFixed(d)));
};
export const fmtP = (p: number): string => (p < 0.0001 ? "<0.0001" : p.toFixed(4));
export const ci = (i: { lower: number; upper: number }, d = 3): string => `${fmt(i.lower, d)} to ${fmt(i.upper, d)}`;
export const pct = (x: number, d = 1): string => `${(x * 100).toFixed(d)}%`;
export const pctCi = (i: { lower: number; upper: number }): string => `${pct(i.lower)} to ${pct(i.upper)}`;

const isVisible = (f: Field, raw: Record<string, string>) => !f.showIf || raw[f.showIf.id] === f.showIf.equals;

/**
 * The browser attributes of a number field's input. Decimal fields get step="any": with a numeric step the browser only accepts
 * min + k x step, so a min of 0.001 with a step of 0.01 turned away the example 0.5 and blocked Calculate. Whole-number fields
 * get step 1 from a whole-number base, which accepts every whole number in range.
 */
export const numberInputAttrs = (f: Field): { min?: number; max?: number; step: number | "any" } => ({
  min: f.min, max: f.max, step: f.integer ? 1 : "any",
});

/** Parse and range-check every visible number field. Returns an error message naming the field. */
export function parseNumbers(fields: Field[], raw: Record<string, string>): { n: Record<string, number> } | { error: string } {
  const n: Record<string, number> = {};
  for (const f of fields) {
    if (f.kind !== "number" || !isVisible(f, raw)) continue;
    const text = (raw[f.id] ?? "").trim();
    if (text === "") return { error: `${f.label} is required.` };
    const v = Number(text);
    if (!Number.isFinite(v)) return { error: `${f.label} must be a number.` };
    if (f.min !== undefined && v < f.min) return { error: `${f.label} must be at least ${f.min}.` };
    if (f.max !== undefined && v > f.max) return { error: `${f.label} must be at most ${f.max}.` };
    if (f.integer && !Number.isInteger(v)) return { error: `${f.label} must be a whole number.` };
    n[f.id] = v;
  }
  return { n };
}

/** Parse a list of numbers separated by spaces, commas, semicolons or new lines. */
export function parseList(text: string, label: string, min = 2): number[] | string {
  const tokens = text.split(/[\s,;]+/).filter(Boolean);
  const out: number[] = [];
  for (const t of tokens) {
    const v = Number(t);
    if (!Number.isFinite(v)) return `${label}: "${t}" is not a number.`;
    out.push(v);
  }
  if (out.length < min) return `${label} needs at least ${min} values.`;
  return out;
}

/**
 * Cells of a grid value: one row per line. A line with tabs (what the grid editor writes and what a spreadsheet pastes) is split on
 * tabs, so empty cells keep their place; a typed line without tabs is split on spaces, commas or semicolons.
 */
export function parseGrid(text: string): string[][] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  while (lines.length > 1 && lines[lines.length - 1].trim() === "") lines.pop();
  return lines.map((line) => (line.includes("\t") ? line.split("\t").map((c) => c.trim()) : line.trim() === "" ? [""] : line.trim().split(/[\s,;]+/)));
}

export const serializeGrid = (cells: string[][]): string => cells.map((row) => row.join("\t")).join("\n");

/** A table of non-negative whole-number counts from a grid value, or an error naming the first bad cell. */
export function parseCountTable(text: string, limits: { minRows: number; maxRows: number; minCols: number; maxCols: number }): number[][] | string {
  const cells = parseGrid(text);
  const cols = Math.max(...cells.map((r) => r.length));
  if (cells.length < limits.minRows || cols < limits.minCols) return `Enter at least ${limits.minRows} rows and ${limits.minCols} columns of counts.`;
  if (cells.length > limits.maxRows || cols > limits.maxCols) return `The table can have at most ${limits.maxRows} rows and ${limits.maxCols} columns.`;
  const out: number[][] = [];
  for (let i = 0; i < cells.length; i++) {
    const row: number[] = [];
    for (let j = 0; j < cols; j++) {
      const t = cells[i][j] ?? "";
      const where = `Row ${i + 1}, column ${j + 1}`;
      if (t === "") return `${where} is empty. Enter a count, or remove the row or column.`;
      const v = Number(t);
      if (!Number.isFinite(v)) return `${where}: "${t}" is not a number.`;
      if (v < 0 || !Number.isInteger(v)) return `${where}: counts must be whole numbers of 0 or more.`;
      row.push(v);
    }
    out.push(row);
  }
  return out;
}

export const CONF_FIELD: Field = {
  id: "conf", label: "Confidence level", kind: "number", default: "0.95", min: 0.5, max: 0.999,
  help: "0.95 is the usual choice. It sets the two-sided significance level (alpha = 1 - confidence).",
};
export const POWER_FIELD: Field = {
  id: "power", label: "Power", kind: "number", default: "0.8", min: 0.5, max: 0.999,
  help: "Probability of detecting the effect if it is real. 0.80 is the usual minimum; 0.90 is common for trials.",
};
export const RATIO_FIELD: Field = {
  id: "ratio", label: "Allocation ratio (group 2 : group 1)", kind: "number", default: "1", min: 0.1, max: 20,
  help: "1 means equal group sizes. 2 means group 2 is twice as large as group 1.",
};
export const NONRESPONSE_FIELD: Field = {
  id: "nonresponse", label: "Expected nonresponse or dropout", kind: "number", default: "0", min: 0, max: 0.95,
  help: "Proportion expected to be lost or refuse, e.g. 0.10 for 10%. The sample is inflated by 1 / (1 - rate).",
};

export const confText = (c: number) => `${fmt(c * 100, 1)}%`;
export const alphaText = (c: number) => fmt(1 - c, 4);

export const shortCite = (c: Calculator) => c.references[0];
