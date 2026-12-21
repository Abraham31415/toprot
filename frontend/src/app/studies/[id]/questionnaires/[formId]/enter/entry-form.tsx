"use client";

import { useState, useTransition } from "react";
import { MAIN_LANGUAGE, type Question } from "@/lib/builders/questionnaire";
import { answerProblem, nextAsked, type Answers } from "@/lib/builders/questionnaire-preview";
import { QuestionView } from "@/components/tools/question-view";
import { submitResponse } from "../../entry-actions";
import { updateResponse } from "../../response-actions";

/**
 * One question per screen with Back and Next, then Save. Works the same as the builder's "Preview as respondent". With `edit`, it opens
 * on a stored response's answers and saves changes with a reason (response management, PR 21).
 */
export function EntryForm({ studyId, formId, questions: qs, language, edit, submit }: {
  studyId: string; formId: string; questions: Question[]; language: string;
  edit?: { responseId: string; answers: Answers; others: Record<string, string>; onDone: () => void };
  /** A public survey (PR 22) saves through its own action and thanks the respondent instead of offering another response. */
  submit?: (answers: Answers, others: Record<string, string>) => Promise<{ error?: string }>;
}) {
  const [inSecond, setInSecond] = useState(false);
  const [answers, setAnswers] = useState<Answers>(edit?.answers ?? {});
  const [others, setOthers] = useState<Record<string, string>>(edit?.others ?? {});
  const [reason, setReason] = useState("");
  const [history, setHistory] = useState<number[]>([]);
  const [at, setAt] = useState(() => nextAsked(qs, {}, -1));
  const [problem, setProblem] = useState("");
  const [saved, setSaved] = useState<number | null>(null);
  const [pending, start] = useTransition();

  const q = at >= 0 ? qs[at] : null;
  const setAnswer = (v: string | string[]) => { if (q) { setAnswers((a) => ({ ...a, [q.id]: v })); setProblem(""); } };
  const next = () => {
    if (!q) return;
    const p = answerProblem(q, answers[q.id], others[q.id]);
    if (p) { setProblem(p); return; }
    setHistory((h) => [...h, at]);
    setAt(nextAsked(qs, answers, at));
  };
  const back = () => {
    const prev = history.at(-1);
    if (prev === undefined) return;
    setProblem(""); setAt(prev); setHistory(history.slice(0, -1));
  };
  const reset = () => { setAnswers({}); setOthers({}); setHistory([]); setProblem(""); setSaved(null); setAt(nextAsked(qs, {}, -1)); };
  const save = () => start(async () => {
    if (edit) {
      const r = await updateResponse(studyId, edit.responseId, answers, others, reason);
      if (r.error) setProblem(r.error); else edit.onDone();
      return;
    }
    if (submit) {
      const r = await submit(answers, others);
      if (r.error) setProblem(r.error); else setSaved(0);
      return;
    }
    const r = await submitResponse(studyId, formId, answers, others);
    if (r.error) setProblem(r.error); else setSaved(r.recordNumber ?? 0);
  });

  if (saved !== null && submit) {
    return (
      <div role="status" className="mt-6 rounded-lg border border-green-200 bg-green-50 p-4 text-center">
        <p className="font-medium text-green-900">Thank you. Your answers were sent.</p>
        <p className="mt-1 text-sm text-green-900/80">You can close this page.</p>
      </div>
    );
  }
  if (saved !== null) {
    return (
      <div className="mt-6 rounded-lg border border-green-200 bg-green-50 p-4 text-center">
        <p className="font-medium text-green-900">Saved as record {saved}.</p>
        <button type="button" onClick={reset} className="mt-3 rounded-md bg-cobalt px-5 py-2 text-sm font-medium text-white">Enter another response</button>
      </div>
    );
  }

  return (
    <div className="mt-4 rounded-lg border border-line bg-white">
      {language && (
        <div className="flex justify-end border-b border-line px-3 py-2">
          <div className="flex rounded-md border border-navy/20 text-xs" role="group" aria-label="Language">
            {[[false, MAIN_LANGUAGE], [true, language]].map(([v, name]) => (
              <button key={String(v)} type="button" aria-pressed={inSecond === v} onClick={() => setInSecond(v as boolean)} className={`px-2.5 py-1.5 ${inSecond === v ? "bg-cobalt text-white" : "text-navy"}`}>{String(name).replace(/\s*\(.*\)$/, "")}</button>
            ))}
          </div>
        </div>
      )}
      <div className="px-4 py-5">
        {q ? (
          <QuestionView q={q} second={inSecond} answer={answers[q.id]} other={others[q.id] ?? ""} onAnswer={setAnswer} onOther={(t) => { setOthers((o) => ({ ...o, [q.id]: t })); setProblem(""); }} />
        ) : (
          <div className="text-center">
            <p className="text-base font-semibold text-navy">End of the questionnaire</p>
            <p className="mt-1 text-sm text-navy/70">{edit ? "Say why you changed the answers, then save." : submit ? "Send your answers, or go back to check them." : "Save the response, or go back to check the answers."}</p>
            {edit && (
              <label className="mt-3 flex flex-col gap-1 text-left text-xs font-medium text-navy/80">
                Reason for the change
                <textarea value={reason} maxLength={500} rows={2} onChange={(e) => { setReason(e.target.value); setProblem(""); }} className="rounded-md border border-navy/25 px-3 py-2 text-sm text-navy" />
              </label>
            )}
          </div>
        )}
        {problem && <p role="alert" className="mt-4 text-sm text-red-700">{problem}</p>}
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-3">
        <button type="button" onClick={back} disabled={!history.length || pending} className="rounded-md border border-navy/25 px-4 py-2 text-sm font-medium text-navy disabled:opacity-40">Back</button>
        {q ? (
          <button type="button" onClick={next} className="rounded-md bg-cobalt px-5 py-2 text-sm font-medium text-white">Next</button>
        ) : (
          <button type="button" onClick={save} disabled={pending} className="rounded-md bg-cobalt px-5 py-2 text-sm font-medium text-white disabled:opacity-50">{pending ? "Saving..." : edit ? "Save changes" : submit ? "Send answers" : "Save response"}</button>
        )}
      </div>
    </div>
  );
}
