"use client";

import { useState } from "react";
import { reviewJournalFit } from "@/app/studies/[id]/writing/ai-actions";
import { FIT_AREA_LABEL, MAX_AIMS_CHARS, SCOPE_LABEL, type JournalReview, type ScopeVerdict } from "@/lib/writing/journal-review";
import { Hint } from "@/components/ds/hint";
import { AiButton, AiError, AiModeSwitch } from "@/components/ai";
import type { AiMode } from "@/lib/ai/modes";

// The AI journal fit review in the Journal tab: the whole saved manuscript read against the target journal, its limits and the aims and
// scope pasted in, as an editor screening a submission would. Every quote shown was found word for word on the server.

const VERDICT: Record<ScopeVerdict, string> = {
  fits: "bg-emerald-50 text-emerald-800", partly: "bg-amber-50 text-amber-900", does_not_fit: "bg-red-50 text-red-800", unclear: "bg-paper text-navy/70",
};

export function JournalFitReview({ studyId, manuscriptId, journalName, canRun, review, onReview, flush, onShow }: {
  studyId: string; manuscriptId: string;
  /** The target journal as chosen now, to say when the saved review was for another one. */
  journalName: string;
  /** May run the review (it uses AI credits): editors and commenters. */
  canRun: boolean;
  /** The latest review, kept by the Journal tab so its ready list sees a new one at once. */
  review: JournalReview | null;
  onReview: (r: JournalReview) => void;
  flush: () => Promise<boolean>;
  /** Selects a quote in the editor; false when the words are no longer there. */
  onShow: (quote: string) => boolean;
}) {
  const [aims, setAims] = useState("");
  const [mode, setMode] = useState<AiMode>("standard");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const run = async () => {
    setBusy(true); setError(null); setNote(null);
    try {
      // The review reads the saved manuscript, so pending edits are saved first.
      await flush();
      const r = await reviewJournalFit(studyId, manuscriptId, aims, crypto.randomUUID(), mode);
      if ("error" in r) { setError(r.error); return; }
      onReview(r.value);
      setNote(r.credits > 0 ? `Used ${r.credits.toLocaleString("en-GB", { maximumFractionDigits: 2 })} AI credit${r.credits === 1 ? "" : "s"}.` : null);
    } catch { setError("The request failed. Try again."); }
    finally { setBusy(false); }
  };

  const show = (q: string) => { if (!onShow(q)) setError("Those words are no longer in the text."); };
  const when = review ? new Date(review.at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";

  return (
    <div className="border-t border-line pt-3">
      <p className="text-xs font-medium text-navy">AI fit review</p>
      <Hint label="About this review">
        Reads your whole manuscript against {journalName}, the limits above and the journal&apos;s aims and scope, the way an editor screens a
        submission. It says whether the topic fits and what an editor is likely to question first. Quotes are only shown when they are found word for
        word in your text. It never predicts acceptance or suggests references. Paste the aims and scope from the journal&apos;s website for a
        scope judgement.
      </Hint>
      {canRun && (
        <div className="mt-1.5 space-y-1.5">
          <label htmlFor="fit-aims" className="block text-[11px] font-medium text-navy">Journal&apos;s aims and scope (optional)</label>
          <textarea id="fit-aims" value={aims} rows={3} maxLength={MAX_AIMS_CHARS} onChange={(e) => setAims(e.target.value)}
            className="w-full min-w-0 rounded-md border border-navy/25 bg-white px-2 py-1.5 text-xs text-navy focus:border-cobalt focus:outline-none" />
          <div className="flex flex-wrap items-center gap-2">
            <AiModeSwitch value={mode} onChange={setMode} disabled={busy} />
            <AiButton onClick={() => void run()} disabled={busy} busy={busy} busyLabel="Reading..." label="Review fit" tone="primary" />
          </div>
        </div>
      )}
      <AiError message={error} className="mt-2" />
      {note && <p role="status" className="mt-1 text-xs text-navy/60">{note}</p>}

      {review && (
        <div className="mt-2 space-y-2 text-xs">
          <p className="text-[11px] text-navy/55">
            {review.journal === journalName ? `Review from ${when}.` : `This review, from ${when}, was for ${review.journal}. Run it again for ${journalName}.`}
          </p>
          <div className="rounded-md border border-line p-2">
            <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${VERDICT[review.scope.verdict]}`}>{SCOPE_LABEL[review.scope.verdict]}</span>
            <p className="mt-1 text-navy/80">{review.scope.reason}</p>
            {review.scope.aimsQuote && <p className="mt-1 italic text-navy/60">Aims and scope: &ldquo;{review.scope.aimsQuote}&rdquo;</p>}
          </div>
          {review.comments.length === 0 ? <p className="text-navy/70">No comments.</p> : (
            <ul className="space-y-1.5">
              {review.comments.map((c, i) => (
                <li key={i} className="rounded-md border border-line p-2">
                  <p className="text-[10px] font-semibold uppercase text-navy/55">{c.severity === "major" ? "Major" : "Minor"} · {FIT_AREA_LABEL[c.area]}</p>
                  <p className="mt-0.5 text-navy">{c.comment}</p>
                  {c.quote && (
                    <button type="button" onClick={() => show(c.quote!)} className="mt-1 block w-full text-left italic text-navy/65 hover:text-cobalt">
                      &ldquo;{c.quote.length > 200 ? `${c.quote.slice(0, 200)}...` : c.quote}&rdquo;
                    </button>
                  )}
                  {c.quoteNotFound && <p className="mt-1 text-[11px] text-navy/55">The words this comment pointed to could not be found in your text.</p>}
                </li>
              ))}
            </ul>
          )}
          {review.strengths.length > 0 && (
            <div>
              <p className="font-medium text-navy">Strengths</p>
              <ul className="mt-0.5 list-disc space-y-0.5 pl-4 text-navy/75">{review.strengths.map((s, i) => <li key={i}>{s}</li>)}</ul>
            </div>
          )}
          <p className="text-[11px] text-navy/55">An AI reading to help you revise, not the journal&apos;s decision.</p>
        </div>
      )}
    </div>
  );
}
