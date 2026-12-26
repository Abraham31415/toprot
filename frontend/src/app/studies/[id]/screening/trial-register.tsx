"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink, Search } from "lucide-react";
import { Hint } from "@/components/ds/hint";
import type { FileItem } from "@/lib/refs/parse-file";
import { importCollectionName, planFileImport, type ImportPlan } from "@/lib/review/file-import";
import { reviewSetForDedupe, searchTrialRegister } from "./import-actions";
import { runScreeningImport, type Imported } from "./import-run";

const field = "w-full rounded-md border border-navy/25 bg-white px-2.5 py-1.5 text-sm text-navy focus:border-cobalt focus:outline-none";
const n = (x: number) => x.toLocaleString("en-GB");
const SOURCE = "ClinicalTrials.gov";

type Found = { items: FileItem[]; total: number; skipped: number; queryText: string; webUrl: string; searchedOn: string };

/**
 * Searches ClinicalTrials.gov and brings every registered study the search finds into Screening, as a register search for PRISMA:
 * the search is logged with the register's count as records identified, and duplicates of records already in the review are
 * skipped and counted.
 */
export function TrialRegisterSearch({ studyId, onDone, onError }: { studyId: string; onDone: (r: Imported, message: string) => void; onError: (t: string) => void }) {
  const router = useRouter();
  const [q, setQ] = useState({ condition: "", intervention: "", terms: "" });
  const [found, setFound] = useState<Found | null>(null);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const busy = progress !== null;
  const empty = !q.condition.trim() && !q.intervention.trim() && !q.terms.trim();

  const search = async () => {
    setFound(null); setPlan(null);
    setProgress("Searching ClinicalTrials.gov...");
    try {
      const r = await searchTrialRegister(studyId, q);
      if (!r.ok) { onError(r.error); return; }
      setFound({ ...r, searchedOn: new Date().toISOString().slice(0, 10) });
      setProgress("Checking for duplicates in the review...");
      const set = await reviewSetForDedupe(studyId);
      if (!set.ok) { onError(set.error); setFound(null); return; }
      setPlan(planFileImport(set.refs, r.items));
    } catch {
      onError("The search could not be run. Try again.");
    } finally {
      setProgress(null);
    }
  };

  const run = async () => {
    if (!found || !plan) return;
    const r = await runScreeningImport({
      studyId, plan, collectionName: importCollectionName(SOURCE, found.searchedOn), refSource: "clinicaltrials", skippedOther: found.skipped,
      search: { source: SOURCE, kind: "register", query: found.queryText, filters: "", searchedOn: found.searchedOn, resultsCount: found.total, recordsIdentified: found.total },
      note: (c) => `Searched from ToProt through the ClinicalTrials.gov data API and imported into the collection "${c}".`, onProgress: setProgress,
    });
    if (!r.ok) { onError(r.error); if (r.refresh) router.refresh(); return; }
    onDone(r.imported, r.message);
    setFound(null); setPlan(null);
    router.refresh();
  };

  return (
    <form className="mt-5 rounded-md border border-line bg-white p-4" onSubmit={(e) => { e.preventDefault(); void (found && plan ? run() : search()); }}>
      <p className="text-sm font-medium text-navy">Search ClinicalTrials.gov</p>
      <Hint label="Why and how" className="mt-1">Cochrane reviews search trial registers as well as databases, to find unpublished and ongoing trials. This searches ClinicalTrials.gov with the same fields as its own search page. Every study found comes into Screening as one record, with its registration number, status and brief summary. The search is logged as a register search, so the PRISMA diagram counts it. Search the WHO ICTRP and other registers on their own sites and import their exports below.</Hint>
      <div className="mt-2 grid gap-3 sm:grid-cols-3">
        <div><label htmlFor="ct-cond" className="block text-xs text-navy/70">Condition or disease</label><input id="ct-cond" className={field} maxLength={500} placeholder="e.g. glaucoma" value={q.condition} disabled={busy} onChange={(e) => { setQ({ ...q, condition: e.target.value }); setFound(null); setPlan(null); }} /></div>
        <div><label htmlFor="ct-intr" className="block text-xs text-navy/70">Intervention or treatment</label><input id="ct-intr" className={field} maxLength={500} placeholder="e.g. latanoprost" value={q.intervention} disabled={busy} onChange={(e) => { setQ({ ...q, intervention: e.target.value }); setFound(null); setPlan(null); }} /></div>
        <div><label htmlFor="ct-term" className="block text-xs text-navy/70">Other terms</label><input id="ct-term" className={field} maxLength={500} value={q.terms} disabled={busy} onChange={(e) => { setQ({ ...q, terms: e.target.value }); setFound(null); setPlan(null); }} /></div>
      </div>
      {found && plan && (
        <div className="mt-3 rounded-md border border-cobalt/40 bg-paper p-3 text-sm text-navy">
          <p className="font-medium">{n(found.total)} {found.total === 1 ? "study" : "studies"} found</p>
          <p className="mt-1 text-xs text-navy/75">{n(plan.unique.length)} to add to Screening, {n(plan.duplicates)} duplicate{plan.duplicates === 1 ? "" : "s"} to skip{found.skipped ? `, ${n(found.skipped)} with no usable title` : ""}.</p>
          <a href={found.webUrl} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs text-cobalt hover:underline">Open this search on ClinicalTrials.gov <ExternalLink className="h-3 w-3" aria-hidden="true" /></a>
        </div>
      )}
      {progress && <p role="status" className="mt-2 text-xs text-navy/70">{progress}</p>}
      {found && plan ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="submit" disabled={busy || !found.total} className="rounded-md bg-cobalt px-4 py-1.5 text-sm font-medium text-white hover:bg-cobalt-dark disabled:opacity-50">Import to Screening</button>
          <button type="button" disabled={busy} onClick={() => { setFound(null); setPlan(null); }} className="rounded-md border border-navy/25 bg-white px-4 py-1.5 text-sm text-navy hover:border-cobalt disabled:opacity-50">Change the search</button>
        </div>
      ) : (
        <button type="submit" disabled={busy || empty} className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-cobalt px-4 py-1.5 text-sm font-medium text-white hover:bg-cobalt-dark disabled:opacity-50"><Search className="h-4 w-4" aria-hidden="true" /> Search</button>
      )}
    </form>
  );
}
