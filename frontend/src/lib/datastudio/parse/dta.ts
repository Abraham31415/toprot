// Stata .dta reader (reorganisation plan, PR 28), in the browser and on the server alike. Reads formats 114 and 115 (Stata 10 to 12)
// and 117, 118 and 119 (Stata 13 onwards), with variable labels, value labels, dates and Stata's missing values (., .a to .z), which
// become empty cells. Long strings (strL) are read too.

import { DataError, type Cell, type Warning } from "../types";
import { Bytes, LATIN1, UTF8, isoDate, isoDateTime, toDataset, type ColumnSpec } from "./binary";
import type { Dataset } from "../types";

type Var = { name: string; type: number; format: string; labelName: string; label: string };
type Limits = { maxRows: number; maxColumns: number };

const STATA_EPOCH_DAYS = -3653; // 1960-01-01 in days since 1970-01-01

/** Missing-value thresholds for each numeric storage type. */
function missing(kind: "byte" | "int" | "long" | "float" | "double", v: number): boolean {
  switch (kind) {
    case "byte": return v > 100;
    case "int": return v > 32740;
    case "long": return v > 2147483620;
    case "float": return !Number.isFinite(v) || v >= 2 ** 127;
    default: return !Number.isFinite(v) || v >= 2 ** 1023;
  }
}

function dateKind(format: string): "date" | "datetime" | null {
  const f = format.toLowerCase();
  if (/^%-?t[cC]/.test(f)) return "datetime";
  if (/^%-?t?d/.test(f)) return "date";
  return null;
}

export function readDta(bytes: Uint8Array, limits?: Limits): { dataset: Dataset; warnings: Warning[]; rows: number } {
  const warnings: Warning[] = [];
  const r = new Bytes(bytes);
  const head = LATIN1.decode(bytes.subarray(0, 11));
  if (head === "<stata_dta>") return readModern(r, warnings, limits);
  const release = bytes[0];
  if (release === 114 || release === 115) return readOld(r, release, warnings, limits);
  if (release >= 102 && release <= 113) throw new DataError("This Stata file is from Stata 9 or older. Open it in a newer Stata and save it again, or export it as CSV.");
  throw new DataError("This does not look like a Stata .dta file.");
}

/** Reads the numeric and string cells of one row into the columns. */
function readRows(r: Bytes, vars: Var[], n: number, decoder: TextDecoder, strl: (cell: Uint8Array) => string | null, release: number): Cell[][] {
  const cols: Cell[][] = vars.map(() => new Array(n));
  const strlWidth = 8;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < vars.length; j++) {
      const t = vars[j].type;
      let v: Cell;
      if (release >= 117) {
        if (t >= 1 && t <= 2045) { const s = r.text(t, decoder); v = s === "" ? null : s; }
        else if (t === 32768) { v = strl(r.bytes(strlWidth)); }
        else if (t === 65526) { const x = r.f64(); v = missing("double", x) ? null : x; }
        else if (t === 65527) { const x = r.f32(); v = missing("float", x) ? null : x; }
        else if (t === 65528) { const x = r.i32(); v = missing("long", x) ? null : x; }
        else if (t === 65529) { const x = r.i16(); v = missing("int", x) ? null : x; }
        else if (t === 65530) { const x = r.i8(); v = missing("byte", x) ? null : x; }
        else throw new DataError("The Stata file has a variable type that cannot be read.");
      } else {
        if (t >= 1 && t <= 244) { const s = r.text(t, decoder); v = s === "" ? null : s; }
        else if (t === 255) { const x = r.f64(); v = missing("double", x) ? null : x; }
        else if (t === 254) { const x = r.f32(); v = missing("float", x) ? null : x; }
        else if (t === 253) { const x = r.i32(); v = missing("long", x) ? null : x; }
        else if (t === 252) { const x = r.i16(); v = missing("int", x) ? null : x; }
        else if (t === 251) { const x = r.i8(); v = missing("byte", x) ? null : x; }
        else throw new DataError("The Stata file has a variable type that cannot be read.");
      }
      cols[j][i] = v;
    }
  }
  return cols;
}

/** Value label tables: name to { code: label }. */
function readValueLabels(r: Bytes, end: number, nameLen: number, decoder: TextDecoder, tagged: boolean): Map<string, Record<string, string>> {
  const out = new Map<string, Record<string, string>>();
  while (r.pos < end) {
    if (tagged) {
      if (LATIN1.decode(r.b.subarray(r.pos, r.pos + 5)) !== "<lbl>") break;
      r.skip(5);
    }
    if (r.pos + 4 > r.b.length) break;
    const len = r.i32();
    if (len <= 0 && !tagged) break;
    const name = r.text(nameLen, decoder);
    r.skip(3);
    const start = r.pos;
    const count = r.i32(), txtLen = r.i32();
    if (count < 0 || count > 100000 || txtLen < 0) throw new DataError("The Stata file's value labels are damaged.");
    const offs = Array.from({ length: count }, () => r.i32());
    const vals = Array.from({ length: count }, () => r.i32());
    const txt = r.bytes(txtLen);
    const table: Record<string, string> = {};
    for (let k = 0; k < count; k++) {
      const o = offs[k];
      if (o < 0 || o >= txt.length) continue;
      const z = txt.indexOf(0, o);
      table[String(vals[k])] = decoder.decode(txt.subarray(o, z < 0 ? txt.length : z));
    }
    out.set(name, table);
    r.pos = start + len;
    if (tagged) r.skip(6); // </lbl>
  }
  return out;
}

function columns(vars: Var[], cols: Cell[][], labels: Map<string, Record<string, string>>, warnings: Warning[], release: number): ColumnSpec[] {
  let unlabelled = 0;
  const specs = vars.map((v, j) => {
    const isNum = release >= 117 ? v.type >= 65526 && v.type <= 65530 : v.type >= 251 && v.type <= 255;
    const kind = isNum ? dateKind(v.format) : null;
    let values = cols[j];
    let type: ColumnSpec["type"] = isNum ? "numeric" : "string";
    if (kind === "date") { values = values.map((x) => (typeof x === "number" ? isoDate(x + STATA_EPOCH_DAYS) : null)); type = "date"; }
    if (kind === "datetime") { values = values.map((x) => (typeof x === "number" ? isoDateTime(x + STATA_EPOCH_DAYS * 86_400_000) : null)); type = "date"; }
    const valueLabels = v.labelName && type === "numeric" ? labels.get(v.labelName) : undefined;
    if (v.labelName && type === "numeric" && !valueLabels) unlabelled++;
    return { name: v.name, label: v.label, type, values, valueLabels } as ColumnSpec;
  });
  if (unlabelled) warnings.push({ level: "note", text: `${unlabelled} variable(s) name a value label set that is not in the file; their codes are kept without labels.` });
  return specs;
}

function checkLimits(nvar: number, nobs: number, limits?: Limits) {
  if (limits && nobs > limits.maxRows) throw new DataError(`The file has ${nobs.toLocaleString("en-GB")} rows, more than the ${limits.maxRows.toLocaleString("en-GB")} your plan allows in one dataset.`);
  if (limits && nvar > limits.maxColumns) throw new DataError(`The file has ${nvar} variables; your plan allows up to ${limits.maxColumns}.`);
}

function readOld(r: Bytes, release: number, warnings: Warning[], limits?: Limits) {
  r.skip(1);
  r.little = r.u8() === 2;
  r.skip(2);
  const nvar = r.u16(), nobs = r.u32();
  checkLimits(nvar, nobs, limits);
  r.skip(81 + 18);
  const types = Array.from({ length: nvar }, () => r.u8());
  const names = Array.from({ length: nvar }, () => r.ascii(33));
  r.skip(2 * (nvar + 1));
  const formats = Array.from({ length: nvar }, () => r.ascii(49));
  const lblNames = Array.from({ length: nvar }, () => r.ascii(33));
  const varLabels = Array.from({ length: nvar }, () => r.text(81, LATIN1));
  // Expansion fields.
  for (;;) { const t = r.u8(), len = r.i32(); if (t === 0 && len === 0) break; r.skip(len); }
  const vars: Var[] = names.map((name, j) => ({ name, type: types[j], format: formats[j], labelName: lblNames[j], label: varLabels[j] }));
  const cols = readRows(r, vars, nobs, LATIN1, () => null, release);
  const labels = readValueLabels(r, r.b.length, 33, LATIN1, false);
  return { dataset: toDataset(columns(vars, cols, labels, warnings, release), warnings), warnings, rows: nobs };
}

function readModern(r: Bytes, warnings: Warning[], limits?: Limits) {
  const tag = (t: string) => {
    const s = `<${t}>`;
    if (LATIN1.decode(r.bytes(s.length)) !== s) throw new DataError("The Stata file is damaged.");
  };
  tag("stata_dta"); tag("header"); tag("release");
  const release = Number(LATIN1.decode(r.bytes(3)));
  if (![117, 118, 119].includes(release)) throw new DataError(`Stata file format ${release} is not supported. Save it from Stata 13 or later, or export it as CSV.`);
  r.skip("</release>".length);
  tag("byteorder");
  r.little = LATIN1.decode(r.bytes(3)) === "LSF";
  r.skip("</byteorder>".length);
  tag("K");
  const nvar = release === 119 ? r.u32() : r.u16();
  r.skip("</K>".length);
  tag("N");
  const nobs = release === 117 ? r.u32() : r.u64();
  r.skip("</N>".length);
  checkLimits(nvar, nobs, limits);
  tag("label");
  const labelLen = release === 117 ? r.u8() : r.u16();
  r.skip(labelLen);
  r.skip("</label>".length);
  tag("timestamp");
  r.skip(r.u8());
  r.skip("</timestamp>".length + "</header>".length);
  tag("map");
  const map = Array.from({ length: 14 }, () => r.u64());
  const decoder = release === 117 ? LATIN1 : UTF8;
  const nameLen = release === 117 ? 33 : 129, fmtLen = release === 117 ? 49 : 57, lblLen = release === 117 ? 81 : 321;

  r.pos = map[2]; tag("variable_types");
  const types = Array.from({ length: nvar }, () => r.u16());
  r.pos = map[3]; tag("varnames");
  const names = Array.from({ length: nvar }, () => r.text(nameLen, decoder));
  r.pos = map[5]; tag("formats");
  const formats = Array.from({ length: nvar }, () => r.text(fmtLen, decoder));
  r.pos = map[6]; tag("value_label_names");
  const lblNames = Array.from({ length: nvar }, () => r.text(nameLen, decoder));
  r.pos = map[7]; tag("variable_labels");
  const varLabels = Array.from({ length: nvar }, () => r.text(lblLen, decoder));

  // Long strings (strL): read the table first so cells can be looked up.
  const strls = new Map<string, string>();
  r.pos = map[10]; tag("strls");
  while (LATIN1.decode(r.b.subarray(r.pos, r.pos + 3)) === "GSO") {
    r.skip(3);
    const v = r.u32();
    const o = release === 117 ? r.u32() : r.u64();
    const t = r.u8();
    const len = r.u32();
    const raw = r.bytes(len);
    const text = t === 130 ? decoder.decode(raw[raw.length - 1] === 0 ? raw.subarray(0, raw.length - 1) : raw) : "[binary]";
    strls.set(`${v}:${o}`, text);
  }
  const strlKey = (cell: Uint8Array): string | null => {
    const view = new DataView(cell.buffer, cell.byteOffset, 8);
    let v: number, o: number;
    if (release === 117) { v = view.getUint32(0, r.little); o = view.getUint32(4, r.little); }
    else if (release === 118) {
      v = view.getUint16(r.little ? 0 : 6, r.little);
      o = r.little ? view.getUint32(2, true) + view.getUint16(6, true) * 2 ** 32 : view.getUint16(0, false) * 2 ** 32 + view.getUint32(2, false);
    } else {
      v = r.little ? cell[0] + cell[1] * 256 + cell[2] * 65536 : cell[7] + cell[6] * 256 + cell[5] * 65536;
      o = r.little ? view.getUint32(3, true) + cell[7] * 2 ** 32 : view.getUint32(0, false) * 256 + cell[4];
    }
    if (v === 0 && o === 0) return null;
    const s = strls.get(`${v}:${o}`);
    return s === undefined || s === "" ? null : s;
  };

  const vars: Var[] = names.map((name, j) => ({ name, type: types[j], format: formats[j], labelName: lblNames[j], label: varLabels[j] }));
  r.pos = map[9]; tag("data");
  const cols = readRows(r, vars, nobs, decoder, strlKey, release);
  r.pos = map[11]; tag("value_labels");
  const labels = readValueLabels(r, map[12], nameLen, decoder, true);
  return { dataset: toDataset(columns(vars, cols, labels, warnings, release), warnings), warnings, rows: nobs };
}
