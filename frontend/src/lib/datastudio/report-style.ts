import type { TableCell } from "./engine/common";

// How the numbers in a results table are written. Kept apart from the results screen, so pages drawn on the server can use it too.

export type ReportStyle = { decimals: number; pStyle: "apa" | "exact" | "stars"; leadingZero: boolean };
export const DEFAULT_REPORT: ReportStyle = { decimals: 2, pStyle: "apa", leadingZero: true };

/** Formats one table cell according to its kind and the chosen reporting style. The stored number is never changed. */
export function formatCell(c: TableCell, kind: string | undefined, st: ReportStyle): string {
  if (c === null) return "–";
  if (typeof c === "string") return c;
  const lz = (s: string) => (st.leadingZero ? s : s.replace(/^(-?)0\./, "$1."));
  if (kind === "int") return Number.isInteger(c) ? c.toLocaleString("en-GB") : c.toFixed(st.decimals);
  if (kind === "p") {
    if (st.pStyle === "exact") return c < 1e-4 ? c.toExponential(2) : lz(c.toFixed(4));
    if (st.pStyle === "stars") return `${lz(c < 0.001 ? "<0.001" : c.toFixed(3))}${c < 0.001 ? "***" : c < 0.01 ? "**" : c < 0.05 ? "*" : ""}`;
    return c < 0.001 ? lz("<0.001") : lz(c.toFixed(3));
  }
  if (kind === "pct") return `${c.toFixed(1)}`;
  const a = Math.abs(c);
  if (a !== 0 && (a >= 1e7 || a < 10 ** -st.decimals / 2)) return c.toExponential(2);
  return lz(c.toFixed(st.decimals));
}
