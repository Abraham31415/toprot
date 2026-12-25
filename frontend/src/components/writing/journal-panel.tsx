"use client";

import { useEffect, useMemo, useState } from "react";
import { ExternalLink } from "lucide-react";
import { setManuscriptCustomJournal, setManuscriptJournal } from "@/app/studies/[id]/writing/actions";
import { ARTICLE_TYPE_LABEL, articleTypeFor, getJournal, journalFit, JOURNALS, limitsFor, missingSections, sectionNodes, submissionLayout, type FitStatus } from "@/lib/writing/journals";
import type { Doc, DocNode } from "@/lib/writing/doc";
import type { Layout } from "@/lib/writing/layout";
import { Hint } from "@/components/ds/hint";
import { CUSTOM_JOURNAL_ID, customLimits, EMPTY_CUSTOM_JOURNAL, type CustomJournal } from "@/lib/writing/custom-journal";
import { CustomJournalForm } from "./custom-journal-form";
import { JournalFitReview } from "./journal-fit-review";
import type { JournalReview } from "@/lib/writing/journal-review";
import { citationCheck, type CheckRef } from "@/lib/writing/checks";
import { guidelineFor, readyList } from "@/lib/writing/ready";
import { getChecklist } from "@/lib/checklists/data";
import { getReportingSetup, type ReportingSetup } from "@/app/studies/[id]/writing/ai-actions";
import { ReadyToSubmit } from "./ready-to-submit";

// The Journal tab: choose the journal a manuscript is for. Choosing one sets its citation style and the submission layout for export,
// and lists how the manuscript fits the journal's limits, with a button to add the sections it asks for.

const LOOK: Record<FitStatus, { mark: string; cls: string }> = {
  ok: { mark: "✓", cls: "text-emerald-700" },
  over: { mark: "!", cls: "text-red-700" },
  missing: { mark: "!", cls: "text-amber-700" },
  unknown: { mark: "·", cls: "text-navy/40" },
};
const publishers = [...new Set(JOURNALS.map((j) => j.publisher))].sort();

export function JournalPanel({ studyId, manuscriptId, initial, initialCustom = null, initialReview = null, canReview, flush, onShow, styleId, checkRefs, readOnly, doc, template, title, citedCount, layout, onLayout, onStyle, onInsert, onMessage }: {
  manuscriptId: string; initial: string | null; readOnly: boolean; doc: Doc;
  /** A journal not in the list, with the limits typed in from its instructions ("Another journal"). */
  initialCustom?: CustomJournal | null;
  studyId: string;
  /** The last AI fit review saved on the manuscript. */
  initialReview?: JournalReview | null;
  /** May run the AI fit review: editors and commenters. */
  canReview: boolean;
  /** Saves pending edits before the AI reads the manuscript. */
  flush: () => Promise<boolean>;
  /** Selects a quote in the editor; false when the words are no longer there. */
  onShow: (quote: string) => boolean;
  /** The manuscript's citation style now. */
  styleId: string;
  /** The project's references, for the citation check in the ready list. */
  checkRefs: CheckRef[];
  /** The manuscript's Writing template, which says the article type (original research, case report or review). */
  template: string;
  title: string;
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
  const [custom, setCustom] = useState<CustomJournal | null>(initialCustom);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const type = articleTypeFor(template);
  const isCustom = journalId === CUSTOM_JOURNAL_ID;
  const journal = isCustom ? undefined : getJournal(journalId);
  // What the check needs, whether the journal is in the list or typed in.
  const typedIn = useMemo(() => (custom ? customLimits(custom) : null), [custom]);
  const view = journal ? { name: journal.name, url: journal.url, limits: limitsFor(journal, type), declined: journal.declines?.[type] }
    : isCustom && custom ? { name: custom.name, url: custom.url, limits: typedIn, declined: undefined } : null;
  const limits = view?.limits ?? null;
  const fit = limits ? journalFit(doc, limits, citedCount, { type, title }) : [];
  const missing = limits ? missingSections(doc, limits) : [];
  const issues = fit.filter((f) => f.status === "over" || f.status === "missing").length;
  const showForm = isCustom && !readOnly && (editing || !custom);

  // The ready list: results that already exist, gathered in one place.
  const [review, setReview] = useState<JournalReview | null>(initialReview);
  const [setup, setSetup] = useState<ReportingSetup | null>(null);
  useEffect(() => {
    let live = true;
    void getReportingSetup(studyId).then((r) => { if (live && r.value) setSetup(r.value); }).catch(() => {});
    return () => { live = false; };
  }, [studyId]);
  const citations = useMemo(() => citationCheck(doc, checkRefs), [doc, checkRefs]);
  const guideline = getChecklist(guidelineFor(template, setup?.suggested ?? null) ?? "");
  const ready = readyList({
    journal: view?.name ?? null, fit: view?.limits ? fit : null,
    journalStyleId: journal?.styleId ?? (isCustom ? custom?.styleId ?? null : null), styleId,
    citations, review,
    reporting: guideline && setup ? { name: guideline.name, total: guideline.items.length, marks: setup.marks[guideline.id] ?? {} } : null,
  });

  const apply = (name: string, styleId: string | null) => {
    if (styleId) onStyle(styleId);
    onLayout(submissionLayout(layout));
    onMessage(styleId ? `Citations now follow ${name}'s style, and Word and PDF exports are double-spaced, 12 pt, for submission.`
      : "Word and PDF exports are now double-spaced, 12 pt, for submission. The citation style stays as it is.");
  };

  const choose = async (id: string) => {
    const next = id || null;
    const prev = journalId;
    setJournalId(next); setError(null); setEditing(false);
    // "Another journal" is saved with its details; until they are filled in, nothing changes.
    if (next === CUSTOM_JOURNAL_ID && !custom) return;
    const j = getJournal(next);
    if (!readOnly) {
      if (j) apply(j.name, j.styleId);
      else if (next === CUSTOM_JOURNAL_ID && custom) apply(custom.name, custom.styleId);
    }
    if (readOnly) return;
    const r = await setManuscriptJournal(manuscriptId, next);
    if (r.error) { setError(r.error); setJournalId(prev); }
  };

  const saveCustom = async (c: CustomJournal) => {
    setSaving(true); setError(null);
    const r = await setManuscriptCustomJournal(manuscriptId, c);
    setSaving(false);
    if (r.error) { setError(r.error); return; }
    setCustom(c); setEditing(false);
    apply(c.name, c.styleId);
  };

  return (
    <div className="space-y-3">
      <ReadyToSubmit items={ready} />
      <div>
        <label htmlFor="ms-journal" className="block text-xs font-medium text-navy">Target journal</label>
        <select id="ms-journal" value={journalId ?? ""} disabled={readOnly} onChange={(e) => void choose(e.target.value)}
          className="mt-1 w-full rounded-md border border-navy/25 bg-white px-2 py-1.5 text-sm text-navy focus:border-cobalt focus:outline-none">
          <option value="">None chosen</option>
          <option value={CUSTOM_JOURNAL_ID}>{custom ? `${custom.name} (typed in)` : "Another journal: type in its limits"}</option>
          {publishers.map((p) => (
            <optgroup key={p} label={p}>
              {JOURNALS.filter((j) => j.publisher === p).map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}
            </optgroup>
          ))}
        </select>
        {!view && !showForm && <Hint label="About this" className="mt-1">Choose the journal you will submit to. Its citation style and a submission layout are applied, and the manuscript is checked against the journal&apos;s limits and the sections it asks for. A case report or review is checked against the journal&apos;s rules for that article type, where they are recorded. For a journal not in the list, choose Another journal and type in its limits. You can still change the style below.</Hint>}
      </div>

      {showForm && (
        <CustomJournalForm initial={custom ?? EMPTY_CUSTOM_JOURNAL} articleLabel={ARTICLE_TYPE_LABEL[type]} busy={saving} onSave={(c) => void saveCustom(c)}
          onCancel={custom ? () => setEditing(false) : undefined} />
      )}

      {view && !showForm && (
        <div className="rounded-md border border-line p-2.5 text-xs">
          {limits ? (
            <>
              <div className="flex items-baseline justify-between gap-2">
                <p className="font-medium text-navy">Fit for {view.name}</p>
                <span className={issues ? "text-amber-800" : "text-emerald-700"}>{issues ? `${issues} to fix` : "Looks ready"}</span>
              </div>
              <p className="mt-0.5 text-[11px] text-navy/55">Checked as {ARTICLE_TYPE_LABEL[type]}.</p>
              <ul className="mt-2 space-y-1.5">
                {fit.map((f) => (
                  <li key={f.id} className="flex gap-1.5">
                    <span aria-hidden="true" className={`w-3 shrink-0 text-center font-bold ${LOOK[f.status].cls}`}>{LOOK[f.status].mark}</span>
                    <span className="min-w-0"><span className="font-medium text-navy">{f.label}</span> <span className="text-navy/70">{f.detail}</span></span>
                  </li>
                ))}
              </ul>
              {limits.note && <p className="mt-2 text-[11px] text-navy/70">{limits.note}</p>}
              {!readOnly && missing.length > 0 && (
                <button type="button" onClick={() => { onInsert(sectionNodes(missing)); onMessage(`Added ${missing.map((s) => s.title).join(", ")} at the end of the manuscript. Move ${missing.length === 1 ? "it" : "them"} to where the journal wants ${missing.length === 1 ? "it" : "them"}.`); }}
                  className="mt-2 rounded-md border border-navy/25 px-2.5 py-1 text-xs text-navy hover:border-cobalt">
                  Add {missing.length === 1 ? `the ${missing[0].title} section` : `the ${missing.length} missing sections`}
                </button>
              )}
            </>
          ) : (
            <p className="text-navy/75">
              {view.declined ?? `No limits for ${ARTICLE_TYPE_LABEL[type]} are recorded here for ${view.name}.`} Its citation style is still applied; check the instructions for anything else.
            </p>
          )}
          {isCustom && !readOnly && (
            <button type="button" onClick={() => setEditing(true)} className="mt-2 block text-[11px] text-cobalt underline">Edit the journal&apos;s details</button>
          )}
          <p className="mt-2 border-t border-line pt-2 text-[11px] text-navy/55">
            Journals change their rules, and article types differ.{" "}
            {view.url ? (
              <>Check the{" "}
                <a href={view.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-cobalt underline">instructions for authors<ExternalLink className="h-3 w-3" aria-hidden="true" /></a>{" "}
                before you submit.</>
            ) : "Check the journal's instructions for authors before you submit."}{" "}
            Many journals also ask for line numbers, which you add in Word.
          </p>
        </div>
      )}
      {view && !showForm && (
        <JournalFitReview studyId={studyId} manuscriptId={manuscriptId} journalName={view.name} canRun={canReview} review={review} onReview={setReview} flush={flush} onShow={onShow} />
      )}
      {error && <p role="alert" className="rounded bg-red-50 px-2 py-1.5 text-xs text-red-800">{error}</p>}
    </div>
  );
}
