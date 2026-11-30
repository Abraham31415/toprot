"use client";

import { useState } from "react";
import { Download, TriangleAlert } from "lucide-react";

export type PackageCounts = { references: number; manuscripts: number; documents: number; analyses: number; datasets: number };

const plural = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

export function packageItems(counts: PackageCounts, includeData: boolean): { label: string; detail: string; included: boolean }[] {
  return [
    { label: "References", detail: counts.references ? `${plural(counts.references, "reference", "references")} as RIS and BibTeX` : "None saved yet", included: counts.references > 0 },
    { label: "Manuscripts", detail: counts.manuscripts ? `${plural(counts.manuscripts, "manuscript", "manuscripts")} as Word files, with citations in each manuscript's chosen style` : "None written yet", included: counts.manuscripts > 0 },
    { label: "Protocol documents", detail: counts.documents ? `The latest of ${plural(counts.documents, "document type", "document types")} you have generated` : "None generated yet", included: counts.documents > 0 },
    { label: "Analyses", detail: counts.analyses ? `${plural(counts.analyses, "saved analysis", "saved analyses")} as CSV tables, with Python scripts where your plan includes them` : "None saved yet", included: counts.analyses > 0 },
    {
      label: "Datasets",
      detail: !counts.datasets ? "No datasets in this study" : includeData ? `${plural(counts.datasets, "dataset", "datasets")} as CSV with a data dictionary` : "Not included. Tick the box below to add them.",
      included: includeData && counts.datasets > 0,
    },
  ];
}

export function PackageDownload({ studyId, counts }: { studyId: string; counts: PackageCounts }) {
  const [includeData, setIncludeData] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const items = packageItems(counts, includeData);
  const nothing = !items.some((i) => i.included);

  async function download() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/studies/${studyId}/package${includeData ? "?data=1" : ""}`);
      if (!res.ok) {
        const d = (await res.json().catch(() => ({}))) as { error?: string };
        setError(d.error ?? "The package could not be built. Try again in a minute.");
        return;
      }
      const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "package.zip";
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch {
      setError("The download did not finish. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-6 rounded-md border border-line bg-white p-5">
      <h2 className="text-sm font-semibold text-navy">What will be included</h2>
      <ul className="mt-3 divide-y divide-line text-sm">
        {items.map((i) => (
          <li key={i.label} className="flex items-start justify-between gap-4 py-2">
            <span className="font-medium text-navy">{i.label}</span>
            <span className={`text-right ${i.included ? "text-navy/80" : "text-navy/50"}`}>{i.detail}</span>
          </li>
        ))}
        <li className="flex items-start justify-between gap-4 py-2">
          <span className="font-medium text-navy">README.txt</span>
          <span className="text-right text-navy/80">A list of every file, and anything that was left out</span>
        </li>
      </ul>

      <label className="mt-5 flex items-start gap-2 text-sm text-navy">
        <input type="checkbox" className="mt-1" checked={includeData} onChange={(e) => setIncludeData(e.target.checked)} disabled={!counts.datasets} />
        <span>Include datasets</span>
      </label>
      {includeData && (
        <p role="alert" className="mt-2 flex gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Datasets can hold personal or sensitive information about participants. Include them only if your ethics approval and data sharing agreements allow it, and remove identifiers first. Anyone you send the file to can read every row.
          </span>
        </p>
      )}

      <div className="mt-5 flex items-center gap-3">
        <button
          type="button"
          onClick={download}
          disabled={busy || nothing}
          className="inline-flex items-center gap-2 rounded-md bg-cobalt px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          {busy ? "Preparing..." : "Download"}
        </button>
        {nothing && <span className="text-sm text-navy/60">There is nothing to include yet.</span>}
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    </section>
  );
}
