"use client";

import { useState } from "react";
import type { Question } from "@/lib/builders/questionnaire";
import { EntryForm } from "@/app/studies/[id]/questionnaires/[formId]/enter/entry-form";
import { submitAsCollector } from "../actions";

/** The one-question-at-a-time entry screen, saving as an assigned collector, then offering another response. */
export function CollectorEntry({ formId, questions, language }: { formId: string; questions: Question[]; language: string }) {
  const [round, setRound] = useState(0);
  const [saved, setSaved] = useState<number | null>(null);
  if (saved !== null) {
    return (
      <div role="status" className="mt-4 rounded-lg border border-green-200 bg-green-50 p-4 text-center">
        <p className="font-medium text-green-900">Saved as record {saved}.</p>
        <button type="button" onClick={() => { setSaved(null); setRound((r) => r + 1); }} className="mt-3 rounded-md bg-cobalt px-5 py-2 text-sm font-medium text-white">Enter another response</button>
      </div>
    );
  }
  return (
    <EntryForm key={round} studyId="" formId={formId} questions={questions} language={language}
      submit={async (a, o) => { const r = await submitAsCollector(formId, a, o); if (!r.error) setSaved(r.recordNumber ?? 0); return { error: r.error }; }} />
  );
}
