// Stata .dta writer: format 118 (Stata 14 and later), little-endian, UTF-8. Numbers are stored as doubles, text as str1 to str2045,
// dates as %td (days since 1960) or %tc (milliseconds since 1960). Missing values and missing codes become Stata's ".", or "" for
// text. Value labels with whole-number codes become Stata value labels; variable labels are kept.

import { nRows, type Dataset } from "../types";
import { cleanColumns, dateParts, hasTimes, integerLabels, safeNames, utf8Cut, type WriteNotes } from "./common";

const DAYS_1960 = 3653; // days from 1960-01-01 to 1970-01-01
const MISSING = 2 ** 1023; // Stata's "." for doubles

class Out {
  private parts: Uint8Array[] = [];
  length = 0;
  push(b: Uint8Array) { this.parts.push(b); this.length += b.length; }
  ascii(s: string) { this.push(new TextEncoder().encode(s)); }
  u8(v: number) { this.push(Uint8Array.of(v)); }
  u16(v: number) { const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, v, true); this.push(b); }
  i32(v: number) { const b = new Uint8Array(4); new DataView(b.buffer).setInt32(0, v, true); this.push(b); }
  u64(v: number) { const b = new Uint8Array(8); const dv = new DataView(b.buffer); dv.setUint32(0, v % 2 ** 32, true); dv.setUint32(4, Math.floor(v / 2 ** 32), true); this.push(b); }
  /** Fixed-width UTF-8 field, padded with NULs. */
  fixed(text: string, width: number) { const b = new Uint8Array(width); b.set(utf8Cut(text, width - 1)); this.push(b); }
  bytes() { const all = new Uint8Array(this.length); let o = 0; for (const p of this.parts) { all.set(p, o); o += p.length; } return all; }
}

type Col = { kind: "num" | "str" | "date" | "datetime"; width: number; labels: [number, string][] };

export function writeDta(d: Dataset, opts: { label?: string } = {}): { bytes: Uint8Array; notes: WriteNotes } {
  const notes: WriteNotes = [];
  const { names, note } = safeNames(d.variables, { max: 32, dots: false, firstUnderscore: true }, "Stata");
  if (note) notes.push(note);
  const n = nRows(d), k = d.variables.length;
  const cols = cleanColumns(d);
  let cut = 0, lost = 0;
  const spec: Col[] = d.variables.map((v, j) => {
    if (v.type === "date") return { kind: hasTimes(cols[j]) ? "datetime" : "date", width: 8, labels: [] };
    if (v.type === "numeric") {
      const labels = integerLabels(v);
      if (v.valueLabels && labels.length < Object.keys(v.valueLabels).length) lost++;
      return { kind: "num", width: 8, labels };
    }
    let w = 1;
    for (const c of cols[j]) if (c !== null) w = Math.max(w, new TextEncoder().encode(String(c)).length);
    if (w > 2045) { cut++; w = 2045; }
    return { kind: "str", width: w, labels: [] };
  });
  if (cut) notes.push(`${cut} text variable${cut === 1 ? " has" : "s have"} values longer than 2,045 bytes; Stata's fixed-width text holds 2,045, so they were shortened.`);
  if (lost) notes.push(`${lost} variable${lost === 1 ? " has" : "s have"} value labels on codes that are not whole numbers; Stata cannot label those, so the codes are kept without labels.`);

  const o = new Out();
  const map = new Array<number>(14).fill(0);
  o.ascii("<stata_dta><header><release>118</release><byteorder>LSF</byteorder><K>"); o.u16(k); o.ascii("</K><N>"); o.u64(n); o.ascii("</N>");
  o.ascii("<label>"); const lbl = utf8Cut(opts.label ?? "", 80); o.u16(lbl.length); o.push(lbl); o.ascii("</label>");
  o.ascii("<timestamp>"); o.u8(0); o.ascii("</timestamp></header>");
  map[1] = o.length; o.ascii("<map>");
  const mapAt = o.length; for (let i = 0; i < 14; i++) o.u64(0);
  o.ascii("</map>");
  map[2] = o.length; o.ascii("<variable_types>"); for (const c of spec) o.u16(c.kind === "str" ? c.width : 65526); o.ascii("</variable_types>");
  map[3] = o.length; o.ascii("<varnames>"); for (const nm of names) o.fixed(nm, 129); o.ascii("</varnames>");
  map[4] = o.length; o.ascii("<sortlist>"); for (let i = 0; i <= k; i++) o.u16(0); o.ascii("</sortlist>");
  map[5] = o.length; o.ascii("<formats>");
  spec.forEach((c, j) => o.fixed(c.kind === "str" ? `%${Math.min(c.width, 244)}s` : c.kind === "date" ? "%td" : c.kind === "datetime" ? "%tc" : d.variables[j].decimals !== undefined ? `%10.${Math.min(d.variables[j].decimals!, 9)}f` : "%10.0g", 57));
  o.ascii("</formats>");
  map[6] = o.length; o.ascii("<value_label_names>"); spec.forEach((c, j) => o.fixed(c.labels.length ? names[j] : "", 129)); o.ascii("</value_label_names>");
  map[7] = o.length; o.ascii("<variable_labels>"); d.variables.forEach((v) => o.fixed(v.label ?? "", 321)); o.ascii("</variable_labels>");
  map[8] = o.length; o.ascii("<characteristics></characteristics>");
  map[9] = o.length; o.ascii("<data>");
  const rowWidth = spec.reduce((s, c) => s + c.width, 0);
  const data = new Uint8Array(rowWidth * n);
  const dv = new DataView(data.buffer);
  let off = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < k; j++) {
      const c = cols[j][i], s = spec[j];
      if (s.kind === "str") { if (c !== null) data.set(utf8Cut(String(c), s.width), off); off += s.width; continue; }
      let x = MISSING;
      if (s.kind === "num") { if (typeof c === "number" && Number.isFinite(c)) x = c; else if (typeof c === "string" && c.trim() !== "" && Number.isFinite(Number(c))) x = Number(c); }
      else { const p = dateParts(c); if (p) x = s.kind === "date" ? p.days + DAYS_1960 : p.ms + DAYS_1960 * 86_400_000; }
      dv.setFloat64(off, x, true); off += 8;
    }
  }
  o.push(data);
  o.ascii("</data>");
  map[10] = o.length; o.ascii("<strls></strls>");
  map[11] = o.length; o.ascii("<value_labels>");
  spec.forEach((c, j) => {
    if (!c.labels.length) return;
    const texts = c.labels.map(([, l]) => utf8Cut(l, 32000));
    const txtLen = texts.reduce((s, t) => s + t.length + 1, 0);
    o.ascii("<lbl>"); o.i32(8 + 8 * c.labels.length + txtLen); o.fixed(names[j], 129); o.push(new Uint8Array(3));
    o.i32(c.labels.length); o.i32(txtLen);
    let at = 0; for (const t of texts) { o.i32(at); at += t.length + 1; }
    for (const [code] of c.labels) o.i32(code);
    for (const t of texts) { o.push(t); o.u8(0); }
    o.ascii("</lbl>");
  });
  o.ascii("</value_labels>");
  map[12] = o.length; o.ascii("</stata_dta>");
  map[13] = o.length;
  const bytes = o.bytes();
  const mv = new DataView(bytes.buffer);
  map.forEach((v, i) => { mv.setUint32(mapAt + i * 8, v % 2 ** 32, true); mv.setUint32(mapAt + i * 8 + 4, Math.floor(v / 2 ** 32), true); });
  return { bytes, notes };
}
