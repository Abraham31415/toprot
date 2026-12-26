"use client";

import { useState } from "react";
import Link from "next/link";
import { FileUp } from "lucide-react";
import { Hint } from "@/components/ds/hint";
import { CloudPickButtons } from "@/components/cloud/cloud-pick";
import { parseReferenceFile, REFERENCE_FILE_ACCEPT, type FileImport } from "@/lib/refs/parse-file";
import { importReferences } from "@/app/studies/[id]/references/actions";
import { sendInBatches } from "@/lib/refs/import-batches";

const field = "w-full rounded-md border border-navy/25 bg-white px-2 py-1.5 text-sm text-navy focus:border-cobalt focus:outline-none";
const btn = "inline-flex shrink-0 items-center gap-1.5 rounded-md border border-navy/25 bg-white px-3 py-1.5 text-sm text-navy hover:border-cobalt hover:text-cobalt disabled:opacity-50";

/**
 * "Import references from a file" on the library page: a Mendeley, Zotero or EndNote export (RIS, BibTeX, EndNote XML or .enw)
 * goes into one project's references, each reference optionally in a collection named after its folder in the file.
 */
export function ReferenceFileImport({ studies }: { studies: { id: string; title: string }[] }) {
  const [staged, setStaged] = useState<(FileImport & { label: string }) | null>(null);
  const [study, setStudy] = useState(studies[0]?.id ?? "");
  const [useFolders, setUseFolders] = useState(true);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ kind: "ok" | "error"; text: string; studyId?: string } | null>(null);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setNote(null);
    if (file.size > 150_000_000) { setStaged(null); setNote({ kind: "error", text: "That file is over 150 MB. Split it and import in parts." }); return; }
    const parsed = parseReferenceFile(file.name, await file.text());
    if ("error" in parsed) { setStaged(null); setNote({ kind: "error", text: parsed.error }); return; }
    setStaged({ ...parsed, label: file.name });
    setUseFolders(true);
  }

  async function doImport() {
    if (!staged || !study) return;
    setBusy(true); setNote(null);
    const folders = useFolders && staged.folders.length > 0;
    try {
      // In parts of at most 100: a whole file can pass the 1 MB limit on a server action's body.
      const { totals, error } = await sendInBatches(staged.items, (part) => importReferences(study, part, "import", null, { useFolders: folders }));
      const r = { saved: totals.saved ?? 0, skipped: totals.skipped ?? 0, invalid: totals.invalid ?? 0, collections: totals.collections ?? 0 };
      if (error) { setNote({ kind: "error", text: r.saved ? `${r.saved} reference${r.saved === 1 ? " was" : "s were"} imported, then the import stopped: ${error}` : error, studyId: r.saved ? study : undefined }); return; }
      const parts = [`Imported ${r.saved} reference${r.saved === 1 ? "" : "s"}`];
      if (r.skipped) parts.push(`${r.skipped} skipped as duplicates`);
      if (r.invalid) parts.push(`${r.invalid} without a title skipped`);
      if (r.collections) parts.push(`${r.collections} new collection${r.collections === 1 ? "" : "s"} from the file's folders`);
      setNote({ kind: "ok", text: `${parts.join(", ")}.`, studyId: study });
      setStaged(null);
    } catch {
      setNote({ kind: "error", text: "The import stopped. Check your connection, then open the project's references to see what was saved before trying again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="group rounded-md border border-line bg-white p-3">
      <summary className="cursor-pointer list-none text-sm font-semibold text-navy [&::-webkit-details-marker]:hidden">Import references from a file</summary>
      <div className="mt-3 flex flex-col gap-3">
        <Hint label="Mendeley, Zotero or EndNote">
          <p>Export your references from Mendeley, Zotero or EndNote as RIS or BibTeX (EndNote XML and .enw work too), then choose the file here. They go into a project&apos;s references. A BibTeX file from Mendeley Desktop names the folders each reference is in, and those become collections. Export files do not hold the PDFs themselves, so add those with Add PDF above.</p>
        </Hint>
        {studies.length === 0 ? (
          <p className="text-sm text-navy/70">Start a project first; references are kept in a project.</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <label className={`${btn} cursor-pointer`}><FileUp className="h-3.5 w-3.5" aria-hidden="true" /> Choose file<input type="file" accept={REFERENCE_FILE_ACCEPT} className="sr-only" onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} /></label>
              <CloudPickButtons accept={REFERENCE_FILE_ACCEPT} onFiles={(files) => onFile(files[0])} />
            </div>
            {staged && (
              <div className="rounded-md border border-cobalt/40 bg-paper p-3">
                <p className="break-words text-sm font-medium text-navy">{staged.items.length} reference{staged.items.length === 1 ? "" : "s"} ready from {staged.label}</p>
                {staged.warnings.map((w) => <p key={w} className="mt-1 text-xs text-[#8a5d1c]">{w}</p>)}
                <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
                  <div className="min-w-0 flex-1">
                    <label htmlFor="ref-file-study" className="block text-xs text-navy/70">Project</label>
                    <select id="ref-file-study" className={field} value={study} onChange={(e) => setStudy(e.target.value)}>
                      {studies.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
                    </select>
                  </div>
                  <button type="button" className="shrink-0 rounded-md bg-cobalt px-4 py-2 text-sm font-medium text-white hover:bg-cobalt-dark disabled:opacity-50" disabled={busy || !study} onClick={doImport}>{busy ? "Importing..." : "Import"}</button>
                  <button type="button" className={btn} disabled={busy} onClick={() => setStaged(null)}>Cancel</button>
                </div>
                {staged.folders.length > 0 && (
                  <label className="mt-2 flex items-start gap-2 text-sm text-navy">
                    <input type="checkbox" className="mt-1" checked={useFolders} onChange={(e) => setUseFolders(e.target.checked)} />
                    <span>Put each in a collection named after its folder ({staged.folders.length} folder{staged.folders.length === 1 ? "" : "s"})</span>
                  </label>
                )}
              </div>
            )}
          </>
        )}
        {note && (
          <p role={note.kind === "error" ? "alert" : "status"} className={`text-sm ${note.kind === "error" ? "text-danger-ink" : "text-navy/70"}`}>
            {note.text}{note.studyId && <> <Link className="text-cobalt underline" href={`/studies/${note.studyId}/references`}>Open the references</Link></>}
          </p>
        )}
      </div>
    </details>
  );
}
