// Excel .xlsx writer: a Data sheet (one row per record, real numbers and dates, optionally value labels instead of codes) and a
// Variables sheet (the data dictionary), so the file explains itself. Uses fflate for the zip; no other dependency.

import { zipSync, strToU8 } from "fflate";
import { nRows, type Cell, type Dataset } from "../types";
import { dateParts, hasTimes, type WriteNotes } from "./common";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
  // Characters XML 1.0 forbids.
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "");

export function colLetter(j: number): string { let s = ""; for (let n = j + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; }

type Out = { v: number; style?: number } | { s: string } | null;

function sheet(rows: Out[][], freeze = true): string {
  const body = rows.map((r, i) => `<row r="${i + 1}">${r.map((c, j) => {
    if (c === null) return "";
    const ref = `${colLetter(j)}${i + 1}`;
    if ("s" in c) return `<c r="${ref}" t="inlineStr"${i === 0 ? ' s="3"' : ""}><is><t xml:space="preserve">${esc(c.s.slice(0, 32767))}</t></is></c>`;
    return `<c r="${ref}"${c.style ? ` s="${c.style}"` : ""}><v>${c.v}</v></c>`;
  }).join("")}</row>`).join("");
  const pane = freeze ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' : "";
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${pane}<sheetData>${body}</sheetData></worksheet>`;
}

export function writeXlsx(d: Dataset, opts: { labels?: boolean } = {}): { bytes: Uint8Array; notes: WriteNotes } {
  const notes: WriteNotes = [];
  const n = nRows(d);
  if (n + 1 > 1_048_576) throw new Error("Excel holds at most 1,048,576 rows.");
  if (d.variables.length > 16_384) throw new Error("Excel holds at most 16,384 columns.");
  const times = d.variables.map((v, j) => v.type === "date" && hasTimes(d.columns[j]));
  const rows: Out[][] = [d.variables.map((v) => ({ s: v.name }))];
  for (let i = 0; i < n; i++) {
    rows.push(d.variables.map((v, j): Out => {
      const c: Cell = d.columns[j][i];
      if (c === null || c === "") return null;
      if (opts.labels && v.valueLabels?.[String(c)] !== undefined) return { s: v.valueLabels[String(c)] };
      if (v.type === "date") { const p = dateParts(c); if (p) return times[j] ? { v: p.ms / 86_400_000 + 25569, style: 2 } : { v: p.days + 25569, style: 1 }; return { s: String(c) }; }
      if (typeof c === "number") return Number.isFinite(c) ? { v: c } : null;
      return { s: c };
    }));
  }
  const dict: Out[][] = [["Variable", "Label", "Type", "Measurement level", "Value labels", "Missing codes"].map((s) => ({ s }))];
  for (const v of d.variables) dict.push([{ s: v.name }, { s: v.label ?? "" }, { s: v.type }, { s: v.measure }, { s: Object.entries(v.valueLabels ?? {}).map(([k, l]) => `${k} = ${l}`).join("; ") }, { s: (v.missingCodes ?? []).join("; ") }]);
  if (d.variables.some((v) => v.missingCodes?.length)) notes.push("Missing-value codes are kept in the Data sheet as they are stored; the Variables sheet lists them.");

  const files: Record<string, Uint8Array> = {
    "[Content_Types].xml": strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'),
    "_rels/.rels": strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'),
    "xl/workbook.xml": strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/><sheet name="Variables" sheetId="2" r:id="rId2"/></sheets></workbook>'),
    "xl/_rels/workbook.xml.rels": strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'),
    "xl/styles.xml": strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/><numFmt numFmtId="165" formatCode="yyyy-mm-dd hh:mm:ss"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>'),
    "xl/worksheets/sheet1.xml": strToU8(sheet(rows)),
    "xl/worksheets/sheet2.xml": strToU8(sheet(dict)),
  };
  return { bytes: zipSync(files, { level: 6 }), notes };
}
