"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FileUp } from "lucide-react";
import { Hint } from "@/components/ds/hint";
import { parseReferenceFile, MAX_IMPORT, REFERENCE_FILE_ACCEPT, type FileItem } from "@/lib/refs/parse-file";
import { sendInBatches } from "@/lib/refs/import-batches";
import { importCollectionName, planFileImport, type ImportPlan } from "@/lib/review/file-import";
import { importReferences } from "../references/actions";
import { abandonFileImport, finishFileImport, reviewSetForDedupe, startFileImport } from "./import-actions";
import type { SearchInput } from "./actions";

const field = "w-full rounded-md border border-navy/25 bg-white px-2.5 py-1.5 text-sm text-navy focus:border-cobalt focus:outline-none";
const btn = "inline-flex items-center gap-1.5 rounded-md border border-navy/25 bg-white px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt disabled:opacity-50";
const n = (x: number) => x.toLocaleString("en-GB");

export type Imported = {
  search: { id: string; source: string; kind: "database" | "register"; query: string; filters: string; searchedOn: string; resultsCount: number; recordsIdentified: number; note: string };
  duplicates: number; other: number;
};

/**
 * Imports a database export (RIS, BibTeX or EndNote) straight into Screening. The search is logged with the file's records as
 * records identified, duplicates of records already in the review set or earlier in the file are skipped and counted, and the
 * records join the review set in a collection of their own.
 */
export function FileImport({ studyId, onDone, onError }: { studyId: string; onDone: (r: Imported, message: string) => void; onError: (t: string) => void }) {
  const router = useRouter();
  const today = new Date().toISOString().slice(0, 10);
  const [form, setForm] = useState({ source: "", kind: "database" as "database" | "register", query: "", filters: "", searchedOn: today });
  const [file, setFile] = useState<{ name: string; items: FileItem[]; warnings: string[] } | null>(null);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const busy = progress !== null;

  const choose = async (f: File | undefined) => {
    setFile(null); setPlan(null);
    if (!f) return;
    if (f.size > 150_000_000) { onError("That file is over 150 MB. Export the search in parts, for example by years."); return; }
    setProgress("Reading the file...");
    try {
      const parsed = parseReferenceFile(f.name, await f.text());
      if ("error" in parsed) { onError(parsed.error); return; }
      // Records identified must be every record in the export, so a file cut short by the import limit is refused, not trimmed.
      if (parsed.warnings.some((w) => w.startsWith("Only the first"))) { onError(`That file holds more than ${n(MAX_IMPORT)} records. Export the search in parts, for example by years, and import each part.`); return; }
      setFile({ name: f.name, items: parsed.items, warnings: parsed.warnings });
      setProgress("Checking for duplicates in the review...");
      const set = await reviewSetForDedupe(studyId);
      if (!set.ok) { onError(set.error); setFile(null); return; }
      setPlan(planFileImport(set.refs, parsed.items));
    } catch {
      onError("The file could not be read. Check that it is a RIS, BibTeX or EndNote export.");
    } finally {
      setProgress(null);
    }
  };

  const run = async () => {
    if (!file || !plan) return;
    const source = form.source.trim();
    const started = await startFileImport(studyId, importCollectionName(source, form.searchedOn));
    if (!started.ok) { onError(started.error); return; }
    const total = plan.unique.length;
    setProgress(`Saving 0 of ${n(total)} records...`);
    let done = 0;
    const { totals, error } = await sendInBatches(plan.unique, async (part) => {
      const r = await importReferences(studyId, part, "import", started.collectionId, { checked: true });
      done += part.length;
      setProgress(`Saving ${n(Math.min(done, total))} of ${n(total)} records...`);
      return r;
    }, { maxCount: 500 });
    if (error) {
      await abandonFileImport(studyId, started.collectionId).catch(() => null);
      setProgress(null);
      onError(`The import stopped (${error}). Nothing was kept and no search was logged, so you can import the file again.`);
      return;
    }
    const invalid = totals.invalid ?? 0;
    const search: SearchInput = {
      source, kind: form.kind, query: form.query, filters: form.filters, searchedOn: form.searchedOn,
      resultsCount: file.items.length, recordsIdentified: file.items.length,
      note: `Imported from ${file.name} into the collection "${started.collectionName}".`,
    };
    const fin = await finishFileImport(studyId, search, { duplicates: plan.duplicates, other: plan.noTitle + invalid });
    setProgress(null);
    if (!fin.ok) { onError(fin.error); router.refresh(); return; }
    const saved = totals.saved ?? 0;
    const other = plan.noTitle + invalid;
    onDone(
      { search: { id: fin.id, source, kind: form.kind, query: form.query.trim(), filters: form.filters.trim(), searchedOn: form.searchedOn, resultsCount: file.items.length, recordsIdentified: file.items.length, note: search.note ?? "" }, duplicates: plan.duplicates, other },
      `Imported ${n(saved)} records from ${source} into Screening. ${n(plan.duplicates)} duplicate${plan.duplicates === 1 ? " was" : "s were"} skipped and added to Duplicates removed${other ? `, and ${n(other)} record${other === 1 ? "" : "s"} with no usable title to Removed for other reasons` : ""}. The search is logged.`,
    );
    setFile(null); setPlan(null); setForm((x) => ({ ...x, query: "", filters: "" }));
    router.refresh();
  };

  return (
    <form className="mt-5 rounded-md border border-line bg-white p-4" onSubmit={(e) => { e.preventDefault(); void run(); }}>
      <p className="text-sm font-medium text-navy">Import a database export</p>
      <Hint label="Which files" className="mt-1">Export every record of the search from Embase, Scopus, Web of Science, CINAHL, PubMed (via a reference manager) or a trials register as RIS, BibTeX or EndNote, with abstracts. The search is logged with the file&apos;s records as records identified, and duplicates of records already in the review are skipped and counted for the PRISMA diagram.</Hint>
      <div className="mt-2 grid gap-3 sm:grid-cols-3">
        <div><label htmlFor="fi-source" className="block text-xs text-navy/70">Database</label><input id="fi-source" className={field} maxLength={60} placeholder="e.g. Embase via Ovid" value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })} /></div>
        <div><label htmlFor="fi-kind" className="block text-xs text-navy/70">Type</label><select id="fi-kind" className={field} value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as "database" | "register" })}><option value="database">Database</option><option value="register">Register (e.g. a trials registry)</option></select></div>
        <div><label htmlFor="fi-date" className="block text-xs text-navy/70">Date searched</label><input id="fi-date" type="date" className={field} value={form.searchedOn} onChange={(e) => setForm({ ...form, searchedOn: e.target.value })} /></div>
      </div>
      <label htmlFor="fi-query" className="mt-3 block text-xs text-navy/70">Search exactly as run</label>
      <textarea id="fi-query" rows={3} maxLength={4000} className={`${field} font-mono`} value={form.query} onChange={(e) => setForm({ ...form, query: e.target.value })} />
      <label htmlFor="fi-limits" className="mt-3 block text-xs text-navy/70">Limits (years, language, study type)</label>
      <input id="fi-limits" className={field} maxLength={1000} value={form.filters} onChange={(e) => setForm({ ...form, filters: e.target.value })} />
      <label className={`${btn} mt-3 cursor-pointer`}><FileUp className="h-3.5 w-3.5" aria-hidden="true" /> Choose export file<input type="file" accept={REFERENCE_FILE_ACCEPT} className="sr-only" disabled={busy} onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ""; }} /></label>
      {file && plan && (
        <div className="mt-3 rounded-md border border-cobalt/40 bg-paper p-3 text-sm text-navy">
          <p className="font-medium">{n(file.items.length)} records in {file.name}</p>
          <p className="mt-1 text-xs text-navy/75">{n(plan.unique.length)} to add to Screening, {n(plan.duplicates)} duplicate{plan.duplicates === 1 ? "" : "s"} to skip{plan.noTitle ? `, ${n(plan.noTitle)} with no title` : ""}.</p>
          {file.warnings.map((w) => <p key={w} className="mt-1 text-xs text-[#8a5d1c]">{w}</p>)}
        </div>
      )}
      {progress && <p role="status" className="mt-2 text-xs text-navy/70">{progress}</p>}
      <button type="submit" disabled={busy || !file || !plan || !form.source.trim() || !form.query.trim()} className="mt-3 rounded-md bg-cobalt px-4 py-1.5 text-sm font-medium text-white hover:bg-cobalt-dark disabled:opacity-50">Import to Screening</button>
    </form>
  );
}
