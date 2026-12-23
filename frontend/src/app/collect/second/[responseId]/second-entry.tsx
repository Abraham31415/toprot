"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Question } from "@/lib/builders/questionnaire";
import { EntryForm } from "@/app/studies/[id]/questionnaires/[formId]/enter/entry-form";
import { submitSecondEntry } from "../../actions";

export function SecondEntry({ responseId, questions, language }: { responseId: string; questions: Question[]; language: string }) {
  const router = useRouter();
  const [matched, setMatched] = useState<boolean | null>(null);
  if (matched !== null) {
    return (
      <div role="status" className={`mt-4 rounded-lg border p-4 text-center ${matched ? "border-green-200 bg-green-50 text-green-900" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
        <p className="font-medium">{matched ? "Both entries match. The record is verified." : "Some answers differ from the first entry. The research team will check them."}</p>
        <button type="button" onClick={() => router.back()} className="mt-2 text-sm underline">Go back</button>
      </div>
    );
  }
  return (
    <EntryForm studyId="" formId="" questions={questions} language={language}
      submit={async (a, o) => { const r = await submitSecondEntry(responseId, a, o); if (!r.error) setMatched(!!r.matched); return { error: r.error }; }} />
  );
}
