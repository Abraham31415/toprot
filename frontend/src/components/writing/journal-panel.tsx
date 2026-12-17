"use client";

import { useMemo, useState } from "react";
import { ExternalLink } from "lucide-react";
import { setManuscriptJournal } from "@/app/studies/[id]/writing/actions";
import { getJournal, journalFit, JOURNALS, missingSections, sectionNodes, submissionLayout, type FitStatus } from "@/lib/writing/journals";
import type { Doc, DocNode } from "@/lib/writing/doc";
import type { Layout } from "@/lib/writing/layout";
import { Hint } from "@/components/ds/hint";

// The Journal tab: choose the journal a manuscript is for. Choosing one sets its citation style and the submission layout for export,
// and lists how the manuscript fits the journal's limits, with a button to add the sections it asks for.

const LOOK: Record<FitStatus, { mark: string; cls: string }> = {
  ok: { mark: "✓", cls: "text-emerald-700" },
  over: { mark: "!", cls: "text-red-700" },
  missing: { mark: "!", cls: "text-amber-700" },
  unknown: { mark: "·", cls: "text-navy/40" },
};
const publishers = [...new Set(JOURNALS.map((j) => j.publisher))].sort();

export function JournalPanel({ manuscriptId, initial, readOnly, doc, citedCount, layout, onLayout, onStyle, onInsert, onMessage }: {
  manuscriptId: string; initial: string | null; readOnly: boolean; doc: Doc;
  /** References cited in the manuscript. */
  citedCount: number;
  layout: Layout; onLayout: (l: Layout) => void;
  /** Sets the manuscript's citation style. */
  onStyle: (styleId: string) => void;
  /** Inserts blocks at the end of the manuscript. */
  onInsert: (nodes: DocNode[]) => void;
  onMessage: (m: string) => void;
}) {
  const [journalId, setJournalId] = useState<string | null>(initial);
  const [error, setError] = useState<string | null>(null);
  const journal = getJournal(journalId);
  const fit = useMemo(() => (journal ? journalFit(doc, journal, citedCount) : []), [doc, journal, citedCount]);
  const missing = journal ? missingSections(doc, journal) : [];
  const issues = fit.filter((f) => f.status === "over" || f.status === "missing").length;

  const choose = async (id: string) => {
    const next = id || null;
    const prev = journalId;
    setJournalId(next); setError(null);
    const j = getJournal(next);
    if (j && !readOnly) {
      onStyle(j.styleId);
      onLayout(submissionLayout(layout));
      onMessage(`Citations now follow ${j.name}'s style, and Word and PDF exports are double-spaced, 12 pt, for submission.`);
    }
    if (readOnly) return;
    const r = await setManuscriptJournal(manuscriptId, next);
    if (r.error) { setError(r.error); setJournalId(prev); }
  };

  return (
    <div className="space-y-3">
      <div>
        <label htmlFor="ms-journal" className="block text-xs font-medium text-navy">Target journal</label>
        <select id="ms-journal" value={journalId ?? ""} disabled={readOnly} onChange={(e) => void choose(e.target.value)}
          className="mt-1 w-full rounded-md border border-navy/25 bg-white px-2 py-1.5 text-sm text-navy focus:border-cobalt focus:outline-none">
          <option value="">None chosen</option>
          {publishers.map((p) => (
            <optgroup key={p} label={p}>
              {JOURNALS.filter((j) => j.publisher === p).map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}
            </optgroup>
          ))}
        </select>
        {!journal && <Hint label="About this" className="mt-1">Choose the journal you will submit to. Its citation style and a submission layout are applied, and the manuscript is checked against the journal&apos;s word limits and the sections it asks for. You can still change the style below.</Hint>}
      </div>

      {journal && (
        <div className="rounded-md border border-line p-2.5 text-xs">
          <div className="flex items-baseline justify-between gap-2">
            <p className="font-medium text-navy">Fit for {journal.name}</p>
            <span className={issues ? "text-amber-800" : "text-emerald-700"}>{issues ? `${issues} to fix` : "Looks ready"}</span>
          </div>
          <p className="mt-0.5 text-[11px] text-navy/55">For an original research article.</p>
          <ul className="mt-2 space-y-1.5">
            {fit.map((f) => (
              <li key={f.id} className="flex gap-1.5">
                <span aria-hidden="true" className={`w-3 shrink-0 text-center font-bold ${LOOK[f.status].cls}`}>{LOOK[f.status].mark}</span>
                <span className="min-w-0"><span className="font-medium text-navy">{f.label}</span> <span className="text-navy/70">{f.detail}</span></span>
              </li>
            ))}
          </ul>
          {!readOnly && missing.length > 0 && (
            <button type="button" onClick={() => { onInsert(sectionNodes(missing)); onMessage(`Added ${missing.map((s) => s.title).join(", ")} at the end of the manuscript. Move ${missing.length === 1 ? "it" : "them"} to where the journal wants ${missing.length === 1 ? "it" : "them"}.`); }}
              className="mt-2 rounded-md border border-navy/25 px-2.5 py-1 text-xs text-navy hover:border-cobalt">
              Add {missing.length === 1 ? `the ${missing[0].title} section` : `the ${missing.length} missing sections`}
            </button>
          )}
          <p className="mt-2 border-t border-line pt-2 text-[11px] text-navy/55">
            Journals change their rules, and article types differ. Check the{" "}
            <a href={journal.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-cobalt underline">instructions for authors<ExternalLink className="h-3 w-3" aria-hidden="true" /></a>{" "}
            before you submit. Many journals also ask for line numbers, which you add in Word.
          </p>
        </div>
      )}
      {error && <p role="alert" className="rounded bg-red-50 px-2 py-1.5 text-xs text-red-800">{error}</p>}
    </div>
  );
}
