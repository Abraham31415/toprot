"use client";

import { useEffect, useState } from "react";
import { checkReporting, getReportingSetup, type ReportingSetup } from "@/app/studies/[id]/writing/ai-actions";
import { saveChecklistItem } from "@/app/studies/[id]/checklists/actions";
import { STATUS_LABEL, type ItemStatus } from "@/lib/checklists/data";
import { markFor, type ReportingItem, type ReportingResult, type ReportingStatus } from "@/lib/writing/reporting";
import { Hint } from "@/components/ds/hint";
import { ButtonLogo } from "@/components/brand/button-logo";

// Submission readiness in the editor's Check tab: the manuscript against a reporting guideline, item by item. Results can be marked on
// the project's checklist (the Checklists tab), one by one or all unmarked items at once; a mark the researcher made is never replaced
// unless they press the button for that item.

const btn = "rounded-md border border-navy/25 px-2.5 py-1 text-xs text-navy hover:border-cobalt disabled:opacity-50";
const primary = "rounded-md bg-cobalt px-3 py-1.5 text-xs font-medium text-white hover:bg-cobalt-dark disabled:opacity-50";

const LOOK: Record<ReportingStatus, { label: string; cls: string }> = {
  reported: { label: "Reported", cls: "bg-emerald-50 text-emerald-800" },
  partly: { label: "Partly", cls: "bg-amber-50 text-amber-900" },
  missing: { label: "Missing", cls: "bg-red-50 text-red-800" },
  unsure: { label: "Check", cls: "bg-amber-50 text-amber-900" },
  not_applicable: { label: "N/A", cls: "bg-paper text-navy/60" },
};
const ORDER: ReportingStatus[] = ["missing", "partly", "unsure", "reported", "not_applicable"];
const needsWork = (s: ReportingStatus) => s === "missing" || s === "partly" || s === "unsure";

export function ReportingCheck({ studyId, manuscriptId, canRun, canMark, flush, onShow, otherBusy }: {
  studyId: string; manuscriptId: string;
  /** May run the check (it uses AI credits): editors and commenters. */
  canRun: boolean;
  /** May write marks on the project's checklist. */
  canMark: boolean;
  flush: () => Promise<boolean>;
  /** Selects a quote in the editor; false when the words are no longer there. */
  onShow: (quote: string) => boolean;
  otherBusy: boolean;
}) {
  const [setup, setSetup] = useState<ReportingSetup | null>(null);
  const [choice, setChoice] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [result, setResult] = useState<ReportingResult | null>(null);
  const [onlyWork, setOnlyWork] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void getReportingSetup(studyId).then((r) => {
      if (!live) return;
      if (r.error || !r.value) { setError(r.error ?? "Could not load the reporting guidelines."); return; }
      setSetup(r.value);
      setChoice(r.value.suggested ?? r.value.checklists[0]?.id ?? "");
    });
    return () => { live = false; };
  }, [studyId]);

  const run = async () => {
    if (!choice) return;
    setBusy(true); setError(null); setNote(null); setResult(null);
    try {
      // The check reads the saved manuscript, so pending edits are saved first.
      await flush();
      const r = await checkReporting(studyId, manuscriptId, choice, crypto.randomUUID());
      if ("error" in r) { setError(r.error); return; }
      setResult(r.value);
      setNote(r.credits > 0 ? `Used ${r.credits.toLocaleString("en-GB", { maximumFractionDigits: 2 })} AI credit${r.credits === 1 ? "" : "s"}.` : null);
    } catch { setError("The request failed. Try again."); }
    finally { setBusy(false); }
  };

  const marks = (result && setup?.marks[result.checklist]) ?? {};
  const setMark = (key: string, status: ItemStatus) =>
    setSetup((s) => (s && result ? { ...s, marks: { ...s.marks, [result.checklist]: { ...(s.marks[result.checklist] ?? {}), [key]: status } } } : s));
  const mark = async (items: ReportingItem[]) => {
    if (!result || !items.length) return;
    setSaving(items.length === 1 ? items[0].key : "all"); setError(null);
    let failed = 0;
    for (const it of items) {
      const m = markFor(it);
      const r = await saveChecklistItem(studyId, result.checklist, it.key, m);
      if (r.ok) setMark(it.key, m.status); else failed++;
    }
    setSaving(null);
    if (failed) setError(`${failed} item${failed === 1 ? "" : "s"} could not be saved to the checklist. Try again.`);
  };

  const name = setup?.checklists.find((c) => c.id === choice)?.name ?? "the guideline";
  const shown = result ? [...result.items].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status)).filter((i) => !onlyWork || needsWork(i.status)) : [];
  const unmarked = result ? result.items.filter((i) => !marks[i.key] && i.status !== "unsure") : [];

  return (
    <div>
      <p className="text-xs font-medium text-navy">Reporting guideline</p>
      <Hint label="About this check">Checks your manuscript against the reporting guideline journals ask for (STROBE, CONSORT, PRISMA, STARD or CARE), item by item, and says what to add. An item counts as reported only when the words that report it are found in your text. When you agree with a result, mark it on the project&apos;s checklist for your submission.</Hint>
      {setup && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <label htmlFor="reporting-guideline" className="sr-only">Reporting guideline</label>
          <select id="reporting-guideline" value={choice} onChange={(e) => { setChoice(e.target.value); setResult(null); }} className="rounded-md border border-navy/25 bg-white px-2 py-1 text-xs text-navy">
            {setup.checklists.map((c) => <option key={c.id} value={c.id}>{c.name}{c.id === setup.suggested ? " (suggested)" : ""}: {c.forDesigns}</option>)}
          </select>
          {canRun && (
            <button type="button" onClick={() => void run()} disabled={busy || otherBusy || !choice} aria-busy={busy} className={`${primary} inline-flex items-center gap-1.5`}>
              {busy ? <><ButtonLogo variant="dark" size={14} />Checking...</> : `Check against ${name}`}
            </button>
          )}
        </div>
      )}
      {setup?.suggested && setup.design && !result && <p className="mt-1 text-[11px] text-navy/55">Suggested from the study design in your protocol (&ldquo;{setup.design}&rdquo;).</p>}

      {result && (
        <div className="mt-2 space-y-2 text-xs">
          <div className="flex flex-wrap gap-1">
            {ORDER.filter((s) => result.counts[s]).map((s) => <span key={s} className={`rounded px-1.5 py-0.5 font-medium ${LOOK[s].cls}`}>{result.counts[s]} {LOOK[s].label.toLowerCase()}</span>)}
          </div>
          <label className="flex items-center gap-1.5 text-navy/70"><input type="checkbox" checked={onlyWork} onChange={(e) => setOnlyWork(e.target.checked)} />Only items that need work</label>
          {shown.length === 0 && <p className="text-navy/70">Nothing needs work by this check. Read the official checklist once more before you submit.</p>}
          <ul className="space-y-1.5">
            {shown.map((it) => {
              const mine = marks[it.key];
              const m = markFor(it);
              return (
                <li key={it.key} className="rounded-md border border-line p-2">
                  <div className="flex items-start gap-1.5">
                    <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${LOOK[it.status].cls}`}>{LOOK[it.status].label}</span>
                    <p className="min-w-0 flex-1 text-navy"><span className="font-medium">{it.key}.</span> {it.topic}</p>
                  </div>
                  {it.note && <p className="mt-1 text-navy/75">{it.note}</p>}
                  {it.quote && (
                    <button type="button" onClick={() => { if (!onShow(it.quote!)) setError("Those words are no longer in the text."); }} className="mt-1 block w-full text-left italic text-navy/65 hover:text-cobalt">
                      {it.where ? <span className="not-italic text-navy/50">{it.where}: </span> : null}&ldquo;{it.quote.length > 200 ? `${it.quote.slice(0, 200)}...` : it.quote}&rdquo;
                    </button>
                  )}
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-navy/55">
                    {mine && <span>On your checklist: {STATUS_LABEL[mine]}</span>}
                    {canMark && mine !== m.status && (
                      <button type="button" disabled={!!saving} onClick={() => void mark([it])} className="text-cobalt underline disabled:opacity-50">
                        {saving === it.key ? "Saving..." : `${mine ? "Change to" : "Mark as"} ${STATUS_LABEL[m.status].toLowerCase()}`}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-2">
            {canMark && unmarked.length > 0 && (
              <button type="button" disabled={!!saving} onClick={() => void mark(unmarked)} className={btn}>{saving === "all" ? "Saving..." : `Mark ${unmarked.length} unmarked item${unmarked.length === 1 ? "" : "s"} on the checklist`}</button>
            )}
            <a href={`/studies/${studyId}/checklists?c=${result.checklist}`} className="text-cobalt underline">Open the checklist</a>
          </div>
          <p className="text-[11px] text-navy/55">Items are numbered as in the official checklist. Read its full wording there before you submit.</p>
        </div>
      )}
      {error && <p role="alert" className="mt-2 rounded bg-red-50 px-2 py-1.5 text-xs text-red-800">{error}</p>}
      {note && <p role="status" className="mt-1 text-xs text-navy/60">{note}</p>}
    </div>
  );
}
