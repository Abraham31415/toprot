"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { DATASET_FORMATS, FORMAT_ENTITLEMENT, exportDataset, type DatasetFormat } from "@/lib/datastudio/write";
import type { Dataset } from "@/lib/datastudio/types";
import { download } from "./chart";

/**
 * Exports the dataset in a chosen format: CSV or Excel (codes or value labels), Stata, SPSS, REDCap (a data dictionary with the data), or
 * a CSV with an R script or Stata do-file that applies the labels and missing codes. The file is made in the browser; the plan check and
 * the record of the export are on the server.
 */
export function ExportMenu({ dataset, baseName, canExport, onDone }: {
  dataset: Dataset; baseName: string;
  canExport: (format: (typeof FORMAT_ENTITLEMENT)[DatasetFormat]) => Promise<boolean>;
  onDone: (notes: string[]) => void;
}) {
  const [format, setFormat] = useState<DatasetFormat>("csv");
  const [busy, setBusy] = useState(false);
  async function go() {
    if (!(await canExport(FORMAT_ENTITLEMENT[format]))) return;
    setBusy(true);
    try {
      const f = exportDataset(format, dataset, baseName);
      download(f.filename, new Blob([f.bytes as BlobPart], { type: f.mime }));
      onDone(f.notes);
    } catch (e) { onDone([`The file could not be made: ${(e as Error).message}`]); }
    finally { setBusy(false); }
  }
  return (
    <span className="ml-auto inline-flex items-center gap-1">
      <label className="sr-only" htmlFor="ds-export-format">Export format</label>
      <select id="ds-export-format" value={format} onChange={(e) => setFormat(e.target.value as DatasetFormat)} className="rounded border border-line bg-white px-1.5 py-1 text-sm text-ink">
        {DATASET_FORMATS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
      </select>
      <button type="button" disabled={busy} onClick={() => void go()} className="inline-flex items-center gap-1 px-2 py-1 text-sm text-primary hover:underline disabled:opacity-50"><Download className="h-4 w-4" aria-hidden="true" />Export</button>
    </span>
  );
}
