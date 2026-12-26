import { sendInBatches } from "@/lib/refs/import-batches";
import type { ImportPlan } from "@/lib/review/file-import";
import { importReferences } from "../references/actions";
import { abandonFileImport, finishFileImport, startFileImport } from "./import-actions";
import type { SearchInput } from "./actions";

const n = (x: number) => x.toLocaleString("en-GB");

export type Imported = {
  search: { id: string; source: string; kind: "database" | "register"; query: string; filters: string; searchedOn: string; resultsCount: number; recordsIdentified: number; note: string };
  duplicates: number; other: number;
};

/**
 * Saves an import plan into Screening, shared by a database export and a ClinicalTrials.gov search: a new collection in the review
 * set, the records in batches, then the logged search and the removals before screening. If saving stops part way, the records
 * and the collection go again and nothing is logged, so the import can be run again from the start.
 */
export async function runScreeningImport(args: {
  studyId: string; plan: ImportPlan; collectionName: string; refSource: "import" | "clinicaltrials";
  search: Omit<SearchInput, "note" | "kind"> & { source: string; kind: "database" | "register"; query: string; filters: string; searchedOn: string; resultsCount: number; recordsIdentified: number };
  note: (collection: string) => string; skippedOther?: number; onProgress: (text: string | null) => void;
}): Promise<{ ok: true; imported: Imported; message: string } | { ok: false; error: string; refresh?: boolean }> {
  const { studyId, plan, search } = args;
  const started = await startFileImport(studyId, args.collectionName);
  if (!started.ok) return { ok: false, error: started.error };
  const total = plan.unique.length;
  args.onProgress(`Saving 0 of ${n(total)} records...`);
  let done = 0;
  const { totals, error } = await sendInBatches(plan.unique, async (part) => {
    const r = await importReferences(studyId, part, args.refSource, started.collectionId, { checked: true });
    done += part.length;
    args.onProgress(`Saving ${n(Math.min(done, total))} of ${n(total)} records...`);
    return r;
  }, { maxCount: 500 });
  if (error) {
    await abandonFileImport(studyId, started.collectionId).catch(() => null);
    args.onProgress(null);
    return { ok: false, error: `The import stopped (${error}). Nothing was kept and no search was logged, so you can run it again.` };
  }
  const other = plan.noTitle + (totals.invalid ?? 0) + (args.skippedOther ?? 0);
  const note = args.note(started.collectionName);
  const fin = await finishFileImport(studyId, { ...search, note }, { duplicates: plan.duplicates, other });
  args.onProgress(null);
  if (!fin.ok) return { ok: false, error: fin.error, refresh: true };
  const saved = totals.saved ?? 0;
  return {
    ok: true,
    imported: { search: { id: fin.id, source: search.source, kind: search.kind, query: search.query.trim(), filters: search.filters.trim(), searchedOn: search.searchedOn, resultsCount: search.resultsCount, recordsIdentified: search.recordsIdentified, note }, duplicates: plan.duplicates, other },
    message: `Imported ${n(saved)} records from ${search.source} into Screening. ${n(plan.duplicates)} duplicate${plan.duplicates === 1 ? " was" : "s were"} skipped and added to Duplicates removed${other ? `, and ${n(other)} record${other === 1 ? "" : "s"} with no usable title to Removed for other reasons` : ""}. The search is logged.`,
  };
}
