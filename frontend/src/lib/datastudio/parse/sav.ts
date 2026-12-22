// SPSS .sav reader (reorganisation plan, PR 28), in the browser and on the server alike. Reads uncompressed and bytecode-compressed
// system files, with long variable names, variable labels, value labels, user-missing values (kept as missing codes), measurement
// levels and dates. Zlib-compressed files (.zsav) are not read: save them in SPSS without that option.

import { DataError, type Cell, type Dataset, type Measure, type Warning } from "../types";
import { Bytes, LATIN1, UTF8, isoDate, isoDateTime, toDataset, type ColumnSpec } from "./binary";

type Limits = { maxRows: number; maxColumns: number };
type RawVar = {
  shortName: string; width: number; label: string; missing: number[]; missingRange: [number, number] | null; format: number;
  /** Number of 8-byte segments this variable takes in a case. */
  slots: number; index: number;
};

const SPSS_EPOCH_SECONDS = -12219379200; // 1582-10-14 in seconds since 1970-01-01
const DATE_FORMATS = new Set([20, 23, 24, 28, 29, 30, 38, 39]);
const DATETIME_FORMATS = new Set([22]);

export function readSav(bytes: Uint8Array, limits?: Limits): { dataset: Dataset; warnings: Warning[]; rows: number } {
  const warnings: Warning[] = [];
  const magic = LATIN1.decode(bytes.subarray(0, 4));
  if (magic === "$FL3") throw new DataError("This SPSS file is zlib-compressed (.zsav). In SPSS choose File > Save As, untick 'Compress with ZLIB', then import it.");
  if (magic !== "$FL2") throw new DataError("This does not look like an SPSS .sav file.");
  const r = new Bytes(bytes, true, 4);
  r.skip(60);
  const layout = r.i32();
  if (layout !== 2 && layout !== 3) {
    r.little = false;
    r.pos -= 4;
    const l2 = r.i32();
    if (l2 !== 2 && l2 !== 3) throw new DataError("The SPSS file is damaged.");
  }
  r.i32(); // nominal case size
  const compression = r.i32();
  if (compression === 2) throw new DataError("This SPSS file is zlib-compressed. In SPSS choose File > Save As, untick 'Compress with ZLIB', then import it.");
  r.i32(); // weight index
  let ncases = r.i32();
  const bias = r.f64();
  r.skip(9 + 8 + 64 + 3);

  const vars: RawVar[] = [];
  const byIndex = new Map<number, RawVar>(); // 1-based dictionary index of each variable's first slot
  let slot = 0;
  const valueLabelSets: { labels: [Uint8Array, string][]; vars: number[] }[] = [];
  let longNames = "", veryLong = "", encoding = "", sysmis = -Number.MAX_VALUE;
  const measures = new Map<number, number>();
  let rawLabels: [Uint8Array, Uint8Array][] = [];

  for (;;) {
    const rec = r.i32();
    if (rec === 2) {
      const type = r.i32(), hasLabel = r.i32(), nMissing = r.i32(), print = r.i32();
      r.i32();
      const shortName = r.ascii(8);
      let label = "";
      if (hasLabel === 1) { const len = r.i32(); label = LATIN1.decode(r.bytes(len)); r.skip((4 - (len % 4)) % 4); }
      const missing: number[] = []; let missingRange: [number, number] | null = null;
      const nm = Math.abs(nMissing);
      const vals = Array.from({ length: nm }, () => r.f64());
      slot++;
      if (type === -1) { const last = vars[vars.length - 1]; if (last) last.slots++; continue; }
      if (nMissing === -2 || nMissing === -3) { missingRange = [vals[0], vals[1]]; if (nMissing === -3) missing.push(vals[2]); }
      else if (type === 0) missing.push(...vals);
      const v: RawVar = { shortName, width: type, label, missing, missingRange, format: (print >> 16) & 0xff, slots: 1, index: slot };
      (v as RawVar & { rawLabel?: string }).rawLabel = label;
      vars.push(v);
      byIndex.set(slot, v);
    } else if (rec === 3) {
      const n = r.i32();
      if (n < 0 || n > 1_000_000) throw new DataError("The SPSS file's value labels are damaged.");
      const labels: [Uint8Array, Uint8Array][] = [];
      for (let k = 0; k < n; k++) {
        const value = r.bytes(8);
        const len = r.u8();
        const text = r.bytes(len);
        r.skip((8 - ((len + 1) % 8)) % 8);
        labels.push([value, text]);
      }
      rawLabels = labels;
      if (r.i32() !== 4) throw new DataError("The SPSS file's value labels are damaged.");
      const count = r.i32();
      const idx = Array.from({ length: count }, () => r.i32());
      valueLabelSets.push({ labels: rawLabels.map(([v, t]) => [v, LATIN1.decode(t)]), vars: idx });
      (valueLabelSets[valueLabelSets.length - 1] as unknown as { raw: [Uint8Array, Uint8Array][] }).raw = rawLabels;
    } else if (rec === 6) {
      const lines = r.i32();
      r.skip(lines * 80);
    } else if (rec === 7) {
      const sub = r.i32(), size = r.i32(), count = r.i32();
      const data = r.bytes(size * count);
      const d = new Bytes(data, r.little);
      if (sub === 4 && size === 8 && count >= 1) sysmis = d.f64();
      else if (sub === 13) longNames = LATIN1.decode(data);
      else if (sub === 14) veryLong = LATIN1.decode(data);
      else if (sub === 20) encoding = LATIN1.decode(data).trim().toLowerCase();
      else if (sub === 11 && size === 4) {
        const per = count / Math.max(1, vars.length);
        if (per === 3 || per === 2) vars.forEach((v, i) => measures.set(v.index, new DataView(data.buffer, data.byteOffset).getInt32(i * per * 4, r.little)));
      }
    } else if (rec === 999) {
      r.i32();
      break;
    } else {
      throw new DataError("The SPSS file is damaged or uses a feature that cannot be read.");
    }
  }

  const decoder = /utf-?8/.test(encoding) ? UTF8 : LATIN1;
  const decode = (raw: string) => (decoder === UTF8 ? UTF8.decode(Uint8Array.from(raw, (c) => c.charCodeAt(0) & 0xff)) : raw);
  // Long names: SHORT=Long pairs separated by tabs.
  const long = new Map<string, string>();
  for (const pair of decode(longNames).split("\t")) { const [a, b] = pair.split("="); if (a && b) long.set(a.trim().toUpperCase(), b.trim()); }
  // Very long strings: SHORT=width pairs; the variable's segments follow it and are joined.
  const veryLongWidth = new Map<string, number>();
  for (const pair of veryLong.split(/[\t\0]+/)) { const [a, b] = pair.split("="); if (a && b) veryLongWidth.set(a.trim().toUpperCase(), Number(b)); }

  if (limits && ncases > limits.maxRows) throw new DataError(`The file has ${ncases.toLocaleString("en-GB")} rows, more than the ${limits.maxRows.toLocaleString("en-GB")} your plan allows in one dataset.`);

  // Group variables: a very long string's segment variables join their head.
  type Out = { head: RawVar; parts: RawVar[]; width: number };
  const outs: Out[] = [];
  for (let i = 0; i < vars.length; i++) {
    const v = vars[i];
    const w = veryLongWidth.get(v.shortName.toUpperCase());
    if (w && v.width > 0) {
      const nseg = Math.ceil(w / 252);
      outs.push({ head: v, parts: vars.slice(i, i + nseg), width: w });
      i += nseg - 1;
    } else outs.push({ head: v, parts: [v], width: v.width });
  }
  if (limits && outs.length > limits.maxColumns) throw new DataError(`The file has ${outs.length} variables; your plan allows up to ${limits.maxColumns}.`);

  // Read the cases.
  const totalSlots = vars.reduce((s, v) => s + v.slots, 0);
  const values: (number | Uint8Array | null)[][] = [];
  const rowCap = limits ? limits.maxRows + 1 : Infinity;
  if (compression === 1) {
    let cmds: number[] = [];
    const next = (): number | "raw" | "space" | "sysmis" | "eof" | "skip" => {
      for (;;) {
        if (!cmds.length) {
          if (r.pos + 8 > r.b.length) return "eof";
          cmds = Array.from(r.bytes(8));
        }
        const c = cmds.shift()!;
        if (c === 0) continue;
        if (c === 252) return "eof";
        if (c === 253) return "raw";
        if (c === 254) return "space";
        if (c === 255) return "sysmis";
        return c - bias;
      }
    };
    outer: while (values.length < rowCap) {
      const row: (number | Uint8Array | null)[] = [];
      for (let s = 0; s < totalSlots; s++) {
        const c = next();
        if (c === "eof") { if (s === 0) break outer; throw new DataError("The SPSS file ends in the middle of a case."); }
        if (c === "raw") row.push(r.bytes(8));
        else if (c === "space") row.push(new Uint8Array(8).fill(32));
        else if (c === "sysmis") row.push(null);
        else if (c === "skip") row.push(null);
        else row.push(c);
      }
      values.push(row);
    }
  } else {
    while (r.pos + totalSlots * 8 <= r.b.length && values.length < rowCap) {
      values.push(Array.from({ length: totalSlots }, () => r.bytes(8)));
    }
  }
  if (limits && values.length > limits.maxRows) throw new DataError(`The file has more than ${limits.maxRows.toLocaleString("en-GB")} rows, the most your plan allows in one dataset.`);
  ncases = values.length;

  // Slot positions of each variable.
  const slotOf = new Map<RawVar, number>();
  let p = 0;
  for (const v of vars) { slotOf.set(v, p); p += v.slots; }
  const numberAt = (x: number | Uint8Array | null): number | null => {
    if (x === null) return null;
    if (typeof x === "number") return x;
    const n = new DataView(x.buffer, x.byteOffset, 8).getFloat64(0, r.little);
    return n === sysmis || !Number.isFinite(n) ? null : n;
  };
  const textAt = (row: (number | Uint8Array | null)[], v: RawVar): Uint8Array => {
    const start = slotOf.get(v)!;
    const parts: Uint8Array[] = [];
    for (let k = 0; k < v.slots; k++) { const x = row[start + k]; parts.push(x instanceof Uint8Array ? x : new Uint8Array(8).fill(32)); }
    const all = new Uint8Array(parts.reduce((s, a) => s + a.length, 0));
    let o = 0; for (const a of parts) { all.set(a, o); o += a.length; }
    return all.subarray(0, Math.min(all.length, v.width));
  };

  // Value labels by variable.
  const labelsOf = new Map<number, Record<string, string>>();
  for (const set of valueLabelSets) {
    const raw = (set as unknown as { raw: [Uint8Array, Uint8Array][] }).raw;
    for (const idx of set.vars) {
      const v = byIndex.get(idx);
      if (!v) continue;
      const table: Record<string, string> = {};
      for (const [val, txt] of raw) {
        const label = decoder.decode(txt).trim();
        if (v.width === 0) { const n = new DataView(val.buffer, val.byteOffset, 8).getFloat64(0, r.little); table[String(n)] = label; }
        else table[decoder.decode(val).trim()] = label;
      }
      labelsOf.set(idx, table);
    }
  }

  let rangesExpanded = 0, rangesDropped = 0;
  const specs: ColumnSpec[] = outs.map((o) => {
    const v = o.head;
    const name = long.get(v.shortName.toUpperCase()) ?? v.shortName;
    const label = decode(v.label);
    const measureCode = measures.get(v.index);
    const measure: Measure | undefined = measureCode === 1 ? "nominal" : measureCode === 2 ? "ordinal" : measureCode === 3 ? "scale" : undefined;
    if (o.width > 0) {
      const vals: Cell[] = values.map((row) => {
        const s = decoder.decode(Uint8Array.from(o.parts.flatMap((part) => Array.from(textAt(row, part).subarray(0, part === o.parts[o.parts.length - 1] ? undefined : 255))))).replace(/\s+$/, "");
        return s === "" ? null : s;
      });
      return { name, label, type: "string", measure: measure === "scale" ? "nominal" : measure, values: vals, valueLabels: labelsOf.get(v.index) };
    }
    const nums = values.map((row) => numberAt(row[slotOf.get(v)!]));
    if (DATE_FORMATS.has(v.format)) return { name, label, type: "date", values: nums.map((x) => (x === null ? null : isoDate((x + SPSS_EPOCH_SECONDS) / 86400))) };
    if (DATETIME_FORMATS.has(v.format)) return { name, label, type: "date", values: nums.map((x) => (x === null ? null : isoDateTime((x + SPSS_EPOCH_SECONDS) * 1000))) };
    const missingCodes: number[] = [...v.missing];
    if (v.missingRange) {
      const [lo, hi] = v.missingRange;
      if (Number.isInteger(lo) && Number.isInteger(hi) && hi - lo <= 20 && hi >= lo) { for (let k = lo; k <= hi; k++) missingCodes.push(k); rangesExpanded++; }
      else rangesDropped++;
    }
    return { name, label, type: "numeric", measure, values: nums, valueLabels: labelsOf.get(v.index), missingCodes: missingCodes.length ? [...new Set(missingCodes)] : undefined };
  });
  if (rangesExpanded) warnings.push({ level: "note", text: `${rangesExpanded} variable(s) had a range of missing values; each value in the range is kept as a missing code.` });
  if (rangesDropped) warnings.push({ level: "warning", text: `${rangesDropped} variable(s) had a wide range of missing values that could not be kept. Declare them as missing codes in the variable view.` });
  return { dataset: toDataset(specs, warnings), warnings, rows: ncases };
}
