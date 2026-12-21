"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { publishForm, setFormStatus } from "./form-actions";

/** Publish, close, reopen, or move a form to the questionnaire's newest version (PR 19). */
export function FormControls({ studyId, questionnaireId, formId, status, newer, full }: {
  studyId: string; questionnaireId: string; formId: string | null; status: "open" | "closed" | null; newer: boolean; full: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (fn: () => Promise<{ error?: string }>) => start(async () => {
    setError(null);
    const r = await fn();
    if (r.error) setError(r.error); else router.refresh();
  });
  const btn = "rounded-md border border-navy/25 px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt disabled:opacity-50";
  return (
    <span className="flex flex-col items-end gap-1">
      <span className="flex flex-wrap justify-end gap-2">
        {!formId && <button type="button" disabled={pending || full} onClick={() => run(() => publishForm(studyId, questionnaireId))} className={btn}>Publish for entry</button>}
        {formId && newer && <button type="button" disabled={pending || (status === "closed" && full)} onClick={() => run(() => publishForm(studyId, questionnaireId))} className={btn}>Use newest version</button>}
        {formId && status === "open" && <button type="button" disabled={pending} onClick={() => run(() => setFormStatus(studyId, formId, "closed"))} className={btn}>Close</button>}
        {formId && status === "closed" && <button type="button" disabled={pending || full} onClick={() => run(() => setFormStatus(studyId, formId, "open"))} className={btn}>Reopen</button>}
      </span>
      {error && <span role="alert" className="text-xs text-red-600">{error}</span>}
    </span>
  );
}
