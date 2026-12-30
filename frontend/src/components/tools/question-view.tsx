"use client";

import { useId } from "react";
import { OTHER, isNumeric, type Question } from "@/lib/builders/questionnaire";

/**
 * One question as a respondent or data collector sees it: the builder's "Preview as respondent" and web data entry share it, so
 * entry looks and checks exactly like the preview. Answers are stored codes (a list for "choose all that apply").
 */
export function QuestionView({ q, second, answer, other, onAnswer, onOther }: { q: Question; second: boolean; answer: string | string[] | undefined; other: string; onAnswer: (v: string | string[]) => void; onOther: (t: string) => void }) {
  const text = second && q.text2 ? q.text2 : q.text;
  const labelAt = (k: number, l: string) => (second && q.labels2[k] ? q.labels2[k] : l);
  const fid = useId();
  const one = typeof answer === "string" ? answer : "";
  const many = Array.isArray(answer) ? answer : [];
  const choseOther = q.other && (q.type === "multi" ? many.includes(OTHER[0]) : one === OTHER[0]);
  const box = "w-full rounded-md border border-navy/25 bg-white px-3 py-2.5 text-base text-navy outline-none focus:border-cobalt focus:ring-2 focus:ring-cobalt/20";
  return (
    <div>
      {q.section && <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{q.section}</p>}
      {q.type === "note" ? (
        <p className="mt-2 rounded-lg bg-soft p-4 text-base text-navy">{text}</p>
      ) : (
        <fieldset className="mt-2">
          <legend className="text-lg font-medium text-navy">
            <span className="text-ink-muted">{q.n}. </span>{text}{!q.required && <span className="ml-1 text-sm font-normal text-ink-muted">(optional)</span>}
          </legend>
          {q.type === "multi" && <p className="mt-1 text-sm text-ink-muted">Select all that apply</p>}
          <div className="mt-4 space-y-2">
            {q.choices.length > 0 ? q.choices.map(([code, label], k) => {
              const checked = q.type === "multi" ? many.includes(code) : one === code;
              return (
                <label key={code} className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-base ${checked ? "border-cobalt bg-soft" : "border-line"}`}>
                  <input type={q.type === "multi" ? "checkbox" : "radio"} name={fid} className="h-5 w-5 accent-cobalt" checked={checked}
                    onChange={() => onAnswer(q.type === "multi" ? (checked ? many.filter((c) => c !== code) : [...many, code]) : code)} />
                  <span className="text-navy">{labelAt(k, label)}</span>
                </label>
              );
            }) : isNumeric(q.type) ? (
              <div className="flex items-center gap-2">
                <input aria-label={q.text} inputMode={q.type === "integer" ? "numeric" : "decimal"} className={box} value={one} onChange={(e) => onAnswer(e.target.value)} />
                {q.unit && <span className="text-sm text-navy/70">{q.unit}</span>}
              </div>
            ) : q.type === "date" ? (
              <input aria-label={q.text} type="date" className={box} value={one} onChange={(e) => onAnswer(e.target.value)} />
            ) : q.type === "time" ? (
              <input aria-label={q.text} type="time" className={box} value={one} onChange={(e) => onAnswer(e.target.value)} />
            ) : q.type === "gps" ? (
              <p className="rounded-lg border border-dashed border-navy/25 p-4 text-sm text-navy/70">The phone records its location here. Web entry does not record a location.</p>
            ) : (
              <textarea aria-label={q.text} rows={3} className={box} value={one} onChange={(e) => onAnswer(e.target.value)} />
            )}
          </div>
          {choseOther && (
            <div className="mt-3">
              <label htmlFor={`${fid}-other`} className="text-sm font-medium text-navy">Please specify the other answer</label>
              <input id={`${fid}-other`} className={`${box} mt-1`} value={other} onChange={(e) => onOther(e.target.value)} />
            </div>
          )}
        </fieldset>
      )}
    </div>
  );
}
