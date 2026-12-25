// SPSS .sav writer: an uncompressed system file, little-endian, UTF-8 (SPSS 16 and later, PSPP, R haven and pyreadstat read it).
// Numbers are doubles, text is A1 to A255, dates are SPSS dates (seconds since 14 October 1582). Up to three missing-value codes per
// variable are declared as SPSS user-missing values; value labels, variable labels, long names and measurement levels are kept.

import { nRows, type Cell, type Dataset, type Variable } from "../types";
import { dateParts, hasTimes, safeNames, utf8Cut, type WriteNotes } from "./common";

const SYSMIS = -Number.MAX_VALUE;
const DAYS_1582 = 141428; // days from 1582-10-14 to 1970-01-01

class Out {
  private parts: Uint8Array[] = [];
  length = 0;
  push(b: Uint8Array) { this.parts.push(b); this.length += b.length; }
  i32(v: number) { const b = new Uint8Array(4); new DataView(b.buffer).setInt32(0, v, true); this.push(b); }
  f64(v: number) { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, v, true); this.push(b); }
  /** Text padded with spaces to exactly `width` bytes. */
  pad(text: string | Uint8Array, width: number) { const b = new Uint8Array(width).fill(0x20); b.set(typeof text === "string" ? utf8Cut(text, width) : text.subarray(0, width)); this.push(b); }
  bytes() { const all = new Uint8Array(this.length); let o = 0; for (const p of this.parts) { all.set(p, o); o += p.length; } return all; }
}

type Spec = { kind: "num" | "str" | "date" | "datetime"; width: number; slots: number; index: number; missing: (number | string)[]; dropCodes: Set<string>; labels: [number | string, string][] };

const fmt = (type: number, w: number, dec: number) => (type << 16) | (w << 8) | dec;

export function writeSav(d: Dataset, opts: { label?: string; now?: Date } = {}): { bytes: Uint8Array; notes: WriteNotes } {
  const notes: WriteNotes = [];
  const { names, note } = safeNames(d.variables, { max: 64, dots: true, firstUnderscore: false }, "SPSS");
  if (note) notes.push(note);
  const n = nRows(d);
  const enc = new TextEncoder();
  // Short (8-byte) names, unique, as the file's own dictionary uses; long names go in their own record.
  const used = new Set<string>();
  const short = names.map((nm, j) => {
    let s = nm.toUpperCase().replace(/\./g, "_").slice(0, 8);
    // On a clash, V<position>, then V<position+1> and so on, until a name no earlier variable has (V3 may already be taken).
    for (let k = j + 1; used.has(s); k++) s = `V${k}`.slice(0, 8);
    used.add(s);
    return s;
  });
  let index = 1, cut = 0, dropped = 0, unlabelled = 0;
  const specs: Spec[] = d.variables.map((v, j) => {
    const col = d.columns[j];
    const codes = v.missingCodes ?? [];
    let s: Spec;
    if (v.type === "date") s = { kind: hasTimes(col) ? "datetime" : "date", width: 0, slots: 1, index, missing: [], dropCodes: new Set(codes.map(String)), labels: [] };
    else if (v.type === "numeric") {
      const num = codes.filter((c) => Number.isFinite(Number(c)) && String(c).trim() !== "").map(Number);
      const keep = num.slice(0, 3);
      const drop = codes.filter((c) => !keep.includes(Number(c)) || String(c).trim() === "");
      const labels = Object.entries(v.valueLabels ?? {}).filter(([k]) => k.trim() !== "" && Number.isFinite(Number(k))).map(([k, l]) => [Number(k), l] as [number, string]);
      if (v.valueLabels && labels.length < Object.keys(v.valueLabels).length) unlabelled++;
      s = { kind: "num", width: 0, slots: 1, index, missing: keep, dropCodes: new Set(drop.map(String)), labels };
    } else {
      let w = 1;
      for (const c of col) if (c !== null) w = Math.max(w, enc.encode(String(c)).length);
      if (w > 255) { cut++; w = 255; }
      const short8 = w <= 8;
      const keep = short8 ? codes.slice(0, 3).map(String) : [];
      const drop = codes.map(String).filter((c) => !keep.includes(c));
      const labels = short8 ? Object.entries(v.valueLabels ?? {}).map(([k, l]) => [k, l] as [string, string]) : [];
      if (!short8 && v.valueLabels && Object.keys(v.valueLabels).length) unlabelled++;
      s = { kind: "str", width: w, slots: Math.ceil(w / 8), index, missing: keep, dropCodes: new Set(drop), labels };
    }
    if (s.dropCodes.size) dropped++;
    index += s.slots;
    return s;
  });
  if (cut) notes.push(`${cut} text variable${cut === 1 ? " has" : "s have"} values longer than 255 bytes, so they were shortened.`);
  if (dropped) notes.push(`${dropped} variable${dropped === 1 ? " has" : "s have"} more missing-value codes than SPSS can declare (three numbers, or three short texts), so those cells are written as empty (system-missing).`);
  if (unlabelled) notes.push(`${unlabelled} variable${unlabelled === 1 ? "'s" : "s'"} value labels could not be carried (codes that are not numbers, or text longer than 8 bytes).`);

  const o = new Out();
  const now = opts.now ?? new Date();
  const mon = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][now.getUTCMonth()];
  const two = (x: number) => String(x).padStart(2, "0");
  // 1. Header
  o.pad("$FL2", 4); o.pad("@(#) SPSS DATA FILE Toprot Data Studio", 60);
  o.i32(2); o.i32(index - 1); o.i32(0); o.i32(0); o.i32(n); o.f64(100);
  o.pad(`${two(now.getUTCDate())} ${mon} ${two(now.getUTCFullYear() % 100)}`, 9); o.pad(`${two(now.getUTCHours())}:${two(now.getUTCMinutes())}:${two(now.getUTCSeconds())}`, 8);
  o.pad(opts.label ?? "", 64); o.push(new Uint8Array(3));
  // 2. Variables
  specs.forEach((s, j) => {
    const v = d.variables[j];
    const dec = s.kind === "num" ? Math.min(v.decimals ?? (d.columns[j].every((c) => c === null || typeof c !== "number" || Number.isInteger(c)) ? 0 : 2), 16) : 0;
    const f = s.kind === "str" ? fmt(1, s.width, 0) : s.kind === "date" ? fmt(20, 11, 0) : s.kind === "datetime" ? fmt(22, 20, 0) : fmt(5, 8 + Math.min(dec, 8), dec);
    o.i32(2); o.i32(s.kind === "str" ? s.width : 0); o.i32(v.label ? 1 : 0); o.i32(s.missing.length); o.i32(f); o.i32(f); o.pad(short[j], 8);
    if (v.label) { const l = utf8Cut(v.label, 255); o.i32(l.length); o.pad(l, Math.ceil(l.length / 4) * 4); }
    for (const m of s.missing) { if (typeof m === "number") o.f64(m); else o.pad(m, 8); }
    for (let k = 1; k < s.slots; k++) { o.i32(2); o.i32(-1); o.i32(0); o.i32(0); o.i32(0); o.i32(0); o.pad("", 8); }
  });
  // 3. Value labels, one set per variable
  specs.forEach((s) => {
    if (!s.labels.length) return;
    o.i32(3); o.i32(s.labels.length);
    for (const [code, label] of s.labels) {
      if (typeof code === "number") o.f64(code); else o.pad(code, 8);
      const t = utf8Cut(label, 120);
      const b = new Uint8Array(Math.ceil((t.length + 1) / 8) * 8).fill(0x20); b[0] = t.length; b.set(t, 1); o.push(b);
    }
    o.i32(4); o.i32(1); o.i32(s.index);
  });
  // 4. Extension records: machine integers (UTF-8), display (measure), long names, encoding.
  o.i32(7); o.i32(3); o.i32(4); o.i32(8); [1, 0, 0, -1, 1, 1, 2, 65001].forEach((x) => o.i32(x));
  o.i32(7); o.i32(11); o.i32(4); o.i32(specs.length * 3);
  specs.forEach((s, j) => { const m: Variable["measure"] = d.variables[j].measure; o.i32(s.kind === "str" && m === "scale" ? 1 : m === "nominal" ? 1 : m === "ordinal" ? 2 : 3); o.i32(s.kind === "str" ? Math.min(s.width, 40) : 8); o.i32(s.kind === "str" ? 0 : 1); });
  const longNames = enc.encode(short.map((s, j) => `${s}=${names[j]}`).join("\t"));
  o.i32(7); o.i32(13); o.i32(1); o.i32(longNames.length); o.push(longNames);
  const encName = enc.encode("UTF-8");
  o.i32(7); o.i32(20); o.i32(1); o.i32(encName.length); o.push(encName);
  o.i32(999); o.i32(0);
  // 5. Data
  const caseBytes = (index - 1) * 8;
  const data = new Uint8Array(caseBytes * n);
  const dv = new DataView(data.buffer);
  let off = 0;
  for (let i = 0; i < n; i++) {
    specs.forEach((s, j) => {
      const raw: Cell = d.columns[j][i];
      const gone = raw === null || raw === "" || s.dropCodes.has(String(raw));
      if (s.kind === "str") {
        const w = s.slots * 8;
        data.fill(0x20, off, off + w);
        if (!gone) data.set(utf8Cut(String(raw), s.width), off);
        off += w; return;
      }
      let x = SYSMIS;
      if (!gone) {
        if (s.kind === "num") { const v = typeof raw === "number" ? raw : Number(raw); if (Number.isFinite(v)) x = v; }
        else { const p = dateParts(raw); if (p) x = (s.kind === "date" ? p.days : p.ms / 86_400_000) * 86400 + DAYS_1582 * 86400; }
      }
      dv.setFloat64(off, x, true); off += 8;
    });
  }
  o.push(data);
  return { bytes: o.bytes(), notes };
}
