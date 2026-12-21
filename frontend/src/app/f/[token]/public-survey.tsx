"use client";

import { useState } from "react";
import type { Question } from "@/lib/builders/questionnaire";
import { EntryForm } from "@/app/studies/[id]/questionnaires/[formId]/enter/entry-form";
import { submitPublicResponse } from "./actions";

/** The consent screen, then the questions one at a time. Declining ends the survey with nothing saved. */
export function PublicSurvey({ token, consent, questions, language }: { token: string; consent: string; questions: Question[]; language: string }) {
  const [step, setStep] = useState<"consent" | "survey" | "declined">("consent");
  if (step === "declined") return <p role="status" className="mt-6 rounded-lg border border-line bg-white p-4 text-sm text-navy/75">Thank you. Nothing was saved. You can close this page.</p>;
  if (step === "consent") {
    return (
      <div className="mt-4 rounded-lg border border-line bg-white p-4">
        <h2 className="text-sm font-semibold text-navy">Before you start</h2>
        <div className="mt-2 space-y-2 text-sm text-navy/85">{consent.split(/\n\s*\n/).map((p, i) => <p key={i}>{p}</p>)}</div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={() => setStep("survey")} className="rounded-md bg-cobalt px-5 py-2 text-sm font-medium text-white">I agree to take part</button>
          <button type="button" onClick={() => setStep("declined")} className="rounded-md border border-navy/25 px-4 py-2 text-sm font-medium text-navy">No, thank you</button>
        </div>
      </div>
    );
  }
  return <EntryForm studyId="" formId="" questions={questions} language={language} submit={(a, o) => submitPublicResponse(token, true, a, o)} />;
}
