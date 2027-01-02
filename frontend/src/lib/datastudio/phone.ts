import type { ResultTable, TableCell } from "./engine/common";

/** The analyses most studies run first. Shown as quick picks on small screens, so nobody scrolls a long list of methods on a phone. */
export const COMMON_METHODS = ["table1", "describe", "frequencies", "crosstab", "ttest_ind", "anova_oneway", "correlation", "associated_factors", "logistic_regression"] as const;

/** One stacked card per table row, for reading a wide result on a phone: the first cell names the row, the rest are label and value pairs. */
export function stackRows(t: ResultTable, format: (c: TableCell, kind: string | undefined) => string): { heading: string; items: { label: string; value: string }[] }[] {
  let above = "";
  return t.rows.map((r) => ({
    // A category sits under its variable in the table; on a card of its own it needs the variable's name.
    heading: ((h) => { if (!/^\s/.test(h)) { above = h.replace(/, n \(%\)$/, ""); return h; } return above ? `${above}: ${h.trim()}` : h.trim(); })(format(r[0] ?? null, t.kinds?.[0])),
    items: r.slice(1).map((c, i) => ({ label: t.columns[i + 1] ?? "", value: format(c, t.kinds?.[i + 1]) })).filter((it) => it.value !== ""),
  }));
}

/** Tab-separated text with the reported formatting, for pasting into a message, Notes, Excel or Sheets. Tabs keep the columns in a spreadsheet. */
export function tableText(t: ResultTable, format: (c: TableCell, kind: string | undefined) => string): string {
  const clean = (s: string) => s.replace(/[\t\r\n]+/g, " ");
  const lines = [clean(t.title), t.columns.map(clean).join("\t"), ...t.rows.map((r) => r.map((c, k) => clean(format(c, t.kinds?.[k]))).join("\t"))];
  for (const n of t.notes ?? []) lines.push(clean(n));
  return lines.join("\n");
}
