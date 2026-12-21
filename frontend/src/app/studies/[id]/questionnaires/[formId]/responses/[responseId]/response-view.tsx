"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Question } from "@/lib/builders/questionnaire";
import type { Answers } from "@/lib/builders/questionnaire-preview";
import { EntryForm } from "../../enter/entry-form";
import { flagResponse, voidResponse } from "../../../response-actions";

const ACTION: Record<string, string> = { edit: "Edited", flag: "Flagged", unflag: "Flag cleared", void: "Voided", restore: "Restored" };

/** The stored answer shown in words: the option label for a coded answer, "Yes"/"No" per option for "choose all that apply". */
function shown(q: Question, rec: Record<string, string>): string {
  if (q.type === "multi") {
    const picked = q.choices.filter(([c]) => rec[`${q.variable}_${c}`] === "1").map(([, l]) => l);
    return picked.join("; ");
  }
  const v = rec[q.variable] ?? "";
  return q.choices.find(([c]) => c === v)?.[1] ?? v;
}

export function ResponseView(p: {
  studyId: string; formId: string; responseId: string; canWrite: boolean; language: string; questions: Question[];
  answersByVariable: Record<string, string>; initial: { answers: Answers; others: Record<string, string> }; problems: string[];
  status: string; flagged: boolean; flagNote: string; voidReason: string;
  history: { id: string; action: string; changes: Record<string, { from: unknown; to: unknown }>; reason: string; at: string }[];
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState(p.flagNote);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ error?: string }>) => start(async () => { setError(null); const r = await fn(); if (r.error) setError(r.error); else router.refresh(); });
  const voided = p.status === "void";
  const btn = "rounded-md border border-navy/25 px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt disabled:opacity-50";

  if (editing) {
    return <EntryForm studyId={p.studyId} formId={p.formId} questions={p.questions} language={p.language}
      edit={{ responseId: p.responseId, answers: p.initial.answers, others: p.initial.others, onDone: () => { setEditing(false); router.refresh(); } }} />;
  }

  return (
    <div className="mt-4 flex flex-col gap-4">
      {voided && <p className="rounded-lg border border-line bg-surface-soft p-3 text-sm text-navy/75">Voided{p.voidReason ? `: ${p.voidReason}` : ""}. It is kept but left out of counts and datasets.</p>}
      {p.flagged && <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Flagged{p.flagNote ? `: ${p.flagNote}` : ""}</p>}
      {p.problems.length > 0 && (
        <ul className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          {p.problems.map((x) => <li key={x}>{x}</li>)}
        </ul>
      )}
      <dl className="divide-y divide-line rounded-lg border border-line bg-white text-sm">
        {p.questions.filter((q) => q.type !== "note" && q.type !== "gps").map((q) => {
          const v = shown(q, p.answersByVariable);
          const other = p.answersByVariable[`${q.variable}_other`];
          return (
            <div key={q.id} className="px-3 py-2">
              <dt className="text-xs text-navy/60">{q.n}. {q.text}</dt>
              <dd className={v ? "text-navy" : "text-navy/40"}>{v || "Not asked or no answer"}{other ? ` (${other})` : ""}</dd>
            </div>
          );
        })}
      </dl>
      {p.canWrite && (
        <div className="flex flex-col gap-3 rounded-lg border border-line bg-white p-3">
          {!voided && <button type="button" onClick={() => setEditing(true)} className="self-start rounded-md bg-cobalt px-3 py-1.5 text-xs font-medium text-white">Edit answers</button>}
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs font-medium text-navy/80">
              Flag note (optional)
              <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} className="rounded-md border border-navy/25 px-2.5 py-1.5 text-sm text-navy" />
            </label>
            <button type="button" disabled={pending} onClick={() => run(() => flagResponse(p.studyId, p.responseId, true, note))} className={btn}>{p.flagged ? "Update flag" : "Flag"}</button>
            {p.flagged && <button type="button" disabled={pending} onClick={() => run(() => flagResponse(p.studyId, p.responseId, false, ""))} className={btn}>Clear flag</button>}
          </div>
          <div className="flex flex-wrap items-end gap-2">
            {!voided && (
              <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs font-medium text-navy/80">
                Reason to void
                <input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} className="rounded-md border border-navy/25 px-2.5 py-1.5 text-sm text-navy" />
              </label>
            )}
            <button type="button" disabled={pending} onClick={() => run(() => voidResponse(p.studyId, p.responseId, !voided, reason))} className={btn}>{voided ? "Restore" : "Void"}</button>
          </div>
          {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
        </div>
      )}
      <section aria-labelledby="history-heading">
        <h2 id="history-heading" className="text-sm font-semibold text-navy">History</h2>
        {p.history.length === 0 ? <p className="mt-1 text-xs text-navy/60">No changes since it was entered.</p> : (
          <ul className="mt-2 space-y-2 text-xs text-navy/75">
            {p.history.map((h) => (
              <li key={h.id} className="rounded-md border border-line bg-white p-2">
                <span className="font-medium text-navy">{ACTION[h.action] ?? h.action}</span>{" "}
                {new Date(h.at).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}
                {h.reason && <span className="block">{h.reason}</span>}
                {Object.entries(h.changes).map(([k, c]) => <span key={k} className="block font-mono">{k}: {String(c.from ?? "empty")} to {String(c.to ?? "empty")}</span>)}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
