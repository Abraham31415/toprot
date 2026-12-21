// Shared pieces for the Stata and SPSS readers (reorganisation plan, PR 28): a bounded byte reader and the step from columns with
// metadata to a Data Studio dataset with valid, unique variable names.

import { DataError, VALID_NAME, type Cell, type Dataset, type Measure, type VarType, type Variable, type Warning } from "../types";

export class Bytes {
  readonly view: DataView;
  constructor(readonly b: Uint8Array, public little = true, public pos = 0) {
    this.view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  }
  need(n: number) { if (n < 0 || this.pos + n > this.b.length) throw new DataError("The file ends early or is damaged."); }
  u8() { this.need(1); return this.b[this.pos++]; }
  i8() { this.need(1); return this.view.getInt8(this.pos++); }
  u16() { this.need(2); const v = this.view.getUint16(this.pos, this.little); this.pos += 2; return v; }
  i16() { this.need(2); const v = this.view.getInt16(this.pos, this.little); this.pos += 2; return v; }
  u32() { this.need(4); const v = this.view.getUint32(this.pos, this.little); this.pos += 4; return v; }
  i32() { this.need(4); const v = this.view.getInt32(this.pos, this.little); this.pos += 4; return v; }
  u64() {
    this.need(8);
    const lo = this.view.getUint32(this.pos + (this.little ? 0 : 4), this.little), hi = this.view.getUint32(this.pos + (this.little ? 4 : 0), this.little);
    this.pos += 8;
    if (hi > 0x1fffff) throw new DataError("The file is too large to read.");
    return hi * 2 ** 32 + lo;
  }
  f32() { this.need(4); const v = this.view.getFloat32(this.pos, this.little); this.pos += 4; return v; }
  f64() { this.need(8); const v = this.view.getFloat64(this.pos, this.little); this.pos += 8; return v; }
  bytes(n: number) { this.need(n); const v = this.b.subarray(this.pos, this.pos + n); this.pos += n; return v; }
  skip(n: number) { this.need(n); this.pos += n; }
  /** Fixed-width text, cut at the first NUL, trailing spaces removed. */
  text(n: number, decoder: TextDecoder) { const raw = this.bytes(n); const z = raw.indexOf(0); return decoder.decode(z < 0 ? raw : raw.subarray(0, z)).replace(/\s+$/, ""); }
  ascii(n: number) { return this.text(n, LATIN1); }
}

export const LATIN1 = new TextDecoder("windows-1252");
export const UTF8 = new TextDecoder("utf-8");

export type ColumnSpec = { name: string; label?: string; type: VarType; measure?: Measure; valueLabels?: Record<string, string>; missingCodes?: (string | number)[]; values: Cell[] };

/** Days from 1970-01-01 to an ISO date. */
export function isoDate(daysSince1970: number): string | null {
  if (!Number.isFinite(daysSince1970)) return null;
  const d = new Date(Math.round(daysSince1970) * 86_400_000);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}
export function isoDateTime(msSince1970: number): string | null {
  if (!Number.isFinite(msSince1970)) return null;
  const d = new Date(Math.round(msSince1970 / 1000) * 1000);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 19);
}

/** Columns to a dataset: names made valid and unique (the original kept as the label when it had to change). */
export function toDataset(cols: ColumnSpec[], warnings: Warning[]): Dataset {
  const used = new Set<string>();
  let renamed = 0;
  const variables: Variable[] = cols.map((c) => {
    let name = c.name.replace(/[^A-Za-z0-9_.]/g, "_").replace(/^([^A-Za-z_])/, "v$1").slice(0, 64) || "var";
    if (!VALID_NAME.test(name)) name = `var${used.size + 1}`;
    let n = name, k = 2;
    while (used.has(n.toLowerCase())) n = `${name.slice(0, 60)}_${k++}`;
    used.add(n.toLowerCase());
    if (n !== c.name) renamed++;
    const v: Variable = { name: n, type: c.type, measure: c.measure ?? (c.type === "numeric" ? (c.valueLabels ? "nominal" : "scale") : "nominal"), role: "none" };
    const label = c.label?.trim() || (n !== c.name ? c.name : "");
    if (label) v.label = label.slice(0, 500);
    if (c.valueLabels && Object.keys(c.valueLabels).length) v.valueLabels = c.valueLabels;
    if (c.missingCodes?.length) v.missingCodes = c.missingCodes;
    return v;
  });
  if (renamed) warnings.push({ level: "note", text: `${renamed} variable name(s) were changed to valid Data Studio names; the original name is kept as the label where there was none.` });
  return { variables, columns: cols.map((c) => c.values) };
}
