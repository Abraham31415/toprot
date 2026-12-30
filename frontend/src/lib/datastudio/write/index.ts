// One entry point for every dataset export format: the bytes to download, their type and name, and notes on anything the format
// could not carry exactly. Runs in the browser, so the data never leave the person's device for an export.

import { zipSync, strToU8 } from "fflate";
import { datasetToCsv } from "../export";
import type { Dataset } from "../types";
import { writeDta } from "./dta";
import { redcapFiles } from "./redcap";
import { rScript, stataDo, stataNames } from "./scripts";
import { writeSav } from "./sav";
import { writeXlsx } from "./xlsx";

export type DatasetFormat = "csv" | "csv_labels" | "xlsx" | "xlsx_labels" | "dta" | "sav" | "redcap" | "r" | "do";

/** The plan entitlement each format needs (ds_plan_limits.exports). */
export const FORMAT_ENTITLEMENT: Record<DatasetFormat, "csv" | "xlsx" | "dta" | "sav" | "redcap" | "r" | "do"> = {
  csv: "csv", csv_labels: "csv", xlsx: "xlsx", xlsx_labels: "xlsx", dta: "dta", sav: "sav", redcap: "redcap", r: "r", do: "do",
};

export const DATASET_FORMATS: { id: DatasetFormat; label: string }[] = [
  { id: "csv", label: "CSV (codes)" }, { id: "csv_labels", label: "CSV (value labels)" },
  { id: "xlsx", label: "Excel (codes)" }, { id: "xlsx_labels", label: "Excel (value labels)" },
  { id: "dta", label: "Stata (.dta)" }, { id: "sav", label: "SPSS (.sav)" }, { id: "redcap", label: "REDCap (.zip)" },
  { id: "r", label: "R script with CSV" }, { id: "do", label: "Stata do-file with CSV" },
];

export type ExportFile = { bytes: Uint8Array; mime: string; filename: string; notes: string[] };

/** Names safe for a downloaded file on any system. */
const fileBase = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) || "dataset";

export function exportDataset(format: DatasetFormat, d: Dataset, base: string): ExportFile {
  const name = fileBase(base);
  switch (format) {
    case "csv": return { bytes: strToU8(datasetToCsv(d)), mime: "text/csv", filename: `${name}.csv`, notes: [] };
    case "csv_labels": return { bytes: strToU8(datasetToCsv(d, true)), mime: "text/csv", filename: `${name} labels.csv`, notes: ["Values with a label are written as the label; use the codes version for analysis in another program."] };
    case "xlsx": case "xlsx_labels": {
      const r = writeXlsx(d, { labels: format === "xlsx_labels" });
      return { bytes: r.bytes, mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", filename: `${name}${format === "xlsx_labels" ? " labels" : ""}.xlsx`, notes: r.notes };
    }
    case "dta": { const r = writeDta(d, { label: base }); return { bytes: r.bytes, mime: "application/x-stata-dta", filename: `${name}.dta`, notes: r.notes }; }
    case "sav": { const r = writeSav(d, { label: base }); return { bytes: r.bytes, mime: "application/x-spss-sav", filename: `${name}.sav`, notes: r.notes }; }
    case "redcap": {
      // A dataset's name can have 120 characters. The browser cuts file names there, which would take ".zip" away, and Windows cannot unzip
      // very long paths, so these names are shorter. The text file has the full name.
      const short = name.slice(0, 60).trim();
      const r = redcapFiles(d, short, base);
      const bytes = zipSync(Object.fromEntries(Object.entries(r.files).map(([file, text]) => [file, strToU8(text)])), { level: 6 });
      return { bytes, mime: "application/zip", filename: `${short} REDCap.zip`, notes: r.notes };
    }
    case "r": case "do": {
      const csv = `${name}.csv`;
      const script = format === "r" ? rScript(d, csv, base) : stataDo(d, csv, base);
      // The Stata CSV's header uses the same Stata-safe names as the do-file.
      const sn = format === "do" ? stataNames(d).names : [];
      const forCsv = format === "do" ? { ...d, variables: d.variables.map((v, j) => ({ ...v, name: sn[j] })) } : d;
      const bytes = zipSync({ [csv]: strToU8(datasetToCsv(forCsv)), [`${name}.${format === "r" ? "R" : "do"}`]: strToU8(script) }, { level: 6 });
      return { bytes, mime: "application/zip", filename: `${name} ${format === "r" ? "R" : "Stata"}.zip`, notes: [] };
    }
  }
}
