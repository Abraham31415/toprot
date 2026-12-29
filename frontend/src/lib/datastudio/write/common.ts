// Shared pieces for the dataset writers (Stata, SPSS, Excel and the R and Stata scripts): which cells count as missing, date
// conversion, value labels that each format can hold, and names the other program accepts.

import { isMissing, type Cell, type Dataset, type Variable } from "../types";

/** Notes for the person about what a format could not carry exactly. */
export type WriteNotes = string[];

/** The cell, or null when Toprot treats it as missing (empty, or one of the variable's missing codes). */
export function clean(v: Variable, c: Cell): Cell { return isMissing(v, c) ? null : c; }

/** Days since 1970-01-01 for "YYYY-MM-DD", or milliseconds for "YYYY-MM-DDTHH:MM(:SS)". Null when the text is not a date. */
export function dateParts(c: Cell): { days: number; ms: number; hasTime: boolean } | null {
  if (typeof c !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?$/.exec(c);
  if (!m) return null;
  const ms = Date.UTC(+m[1], +m[2] - 1, +m[3], m[4] ? +m[4] : 0, m[5] ? +m[5] : 0, m[6] ? +m[6] : 0);
  if (!Number.isFinite(ms)) return null;
  return { days: Math.floor(ms / 86_400_000), ms, hasTime: !!m[4] };
}

/** True when a date column holds times as well as days. */
export function hasTimes(col: Cell[]): boolean { return col.some((c) => typeof c === "string" && /\d{2}:\d{2}/.test(c)); }

/** Value labels whose codes are whole numbers, as Stata and SPSS numeric labels need. */
export function integerLabels(v: Variable): [number, string][] {
  if (!v.valueLabels) return [];
  return Object.entries(v.valueLabels).filter(([k]) => /^-?\d+$/.test(k.trim()) && Math.abs(Number(k)) <= 2147483620).map(([k, l]) => [Number(k), l] as [number, string]).sort((a, b) => a[0] - b[0]);
}

export type NameRules = {
  max: number; dots: boolean; firstUnderscore: boolean; upper?: boolean;
  /** Lower-case letters only, never two underscores together and none at the end. */
  lower?: boolean;
  /** Names the program refuses or keeps for itself. They get "v_" in front. */
  refused?: (name: string) => boolean;
};

/**
 * Names another program accepts: allowed characters only, a valid first character, no longer than `max` bytes, and unique without
 * regard to case. Returns the new names and a note listing any that changed.
 */
export function safeNames(vars: Variable[], opts: NameRules, program: string): { names: string[]; note: string | null } {
  const seen = new Set<string>();
  const changed: string[] = [];
  const tidy = (n: string) => (opts.lower ? n.replace(/_+/g, "_").replace(/_$/, "") : n);
  const names = vars.map((v) => {
    let n = (opts.lower ? v.name.toLowerCase() : v.name).replace(opts.dots ? /[^A-Za-z0-9_.]/g : /[^A-Za-z0-9_]/g, "_");
    if (!opts.dots) n = n.replace(/\./g, "_");
    if (opts.dots) n = n.replace(/\.+$/, "");
    n = tidy(n);
    if (!/^[A-Za-z]/.test(n) && !(opts.firstUnderscore && n.startsWith("_"))) n = `v${n}`;
    if (opts.refused?.(n)) n = `v_${n}`;
    // A trailing _<digits> (a "choose all that apply" option code, a wave number) is kept when the name is cut or made unique: the
    // middle is shortened instead, so q4_long_question_text_2 still ends in _2 and a clash counter goes before it.
    const tail = /_\d+$/.exec(n)?.[0] ?? "";
    const fit = (extra: string) => {
      const t = tail.length + extra.length < opts.max - 1 ? tail : "";
      const head = t ? n.slice(0, n.length - t.length) : n;
      return tidy(head.slice(0, opts.max - extra.length - t.length) + extra + t);
    };
    let out = fit(""), k = 1;
    while (seen.has(out.toLowerCase())) out = fit(`_${k++}`);
    seen.add(out.toLowerCase());
    if (out !== v.name) changed.push(`${v.name} → ${out}`);
    return out;
  });
  return { names, note: changed.length ? `${program} does not accept some names, so ${changed.length} variable${changed.length === 1 ? " was" : "s were"} renamed: ${changed.slice(0, 8).join(", ")}${changed.length > 8 ? ", …" : ""}.` : null };
}

/** UTF-8 bytes of the text, cut to at most `max` bytes without splitting a character. */
export function utf8Cut(text: string, max: number): Uint8Array {
  const b = new TextEncoder().encode(text);
  if (b.length <= max) return b;
  let end = max;
  while (end > 0 && (b[end] & 0xc0) === 0x80) end--;
  return b.subarray(0, end);
}

/** A column's values after missing codes are blanked. */
export function cleanColumns(d: Dataset): Cell[][] { return d.columns.map((col, j) => col.map((c) => clean(d.variables[j], c))); }
