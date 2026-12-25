"use client";

import { useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { formSyncState, responsesToDatasetAction, type FormSync } from "@/app/studies/[id]/questionnaires/dataset-actions";
import { updateText } from "@/app/studies/[id]/questionnaires/to-dataset-button";

/**
 * Keeps a form's dataset up to date with its responses. When responses were added, edited or voided since the last update, plans with
 * live datasets update by themselves on opening; other plans show an Update button. Either way the saved cleaning is applied again.
 */
export function FormSyncBanner({ studyId, datasetId, canWrite, busy, onUpdated }: { studyId: string; datasetId: string; canWrite: boolean; busy: boolean; onUpdated: (text: string) => void }) {
  const [state, setState] = useState<FormSync | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<{ text: string; blocked: boolean } | null>(null);
  const auto = useRef(false);

  async function update(fresh = false) {
    if (!state) return;
    setWorking(true); setError(null);
    const r = await responsesToDatasetAction(studyId, state.formId, { fresh });
    setWorking(false);
    if (r.error) { setError({ text: r.error, blocked: !!r.cleaningBlocked }); return; }
    setState(null);
    onUpdated(`Updated from the form "${state.title}": ${updateText(r)}`);
  }

  useEffect(() => {
    let live = true;
    formSyncState(studyId, datasetId).then((s) => { if (live) setState(s && s.changed ? s : null); }, () => undefined);
    return () => { live = false; };
  }, [studyId, datasetId]);

  // Live datasets: update once, on opening, when nothing unsaved is in the way. Not after a restore or a combine, where the update
  // would stop with "cannot be applied again" each time; the Update button then offers the choice.
  useEffect(() => {
    if (!state || !state.live || state.blocked || !canWrite || busy || auto.current) return;
    auto.current = true;
    void update();
  });

  if (!state && !error) return null;
  return (
    <div role="status" className="flex flex-wrap items-center gap-2 rounded-control border border-info-line bg-info-bg p-2 text-sm text-info-ink">
      {state && (
        <span className="min-w-0 flex-1">
          {working ? "Updating from the form…" : state.newResponses > 0
            ? `${state.newResponses} new response${state.newResponses === 1 ? "" : "s"} in the form "${state.title}".`
            : `Responses in the form "${state.title}" changed since the last update.`}
        </span>
      )}
      {error && <span role="alert" className="min-w-0 flex-1 text-danger-ink">{error.text}</span>}
      {canWrite && state && !working && (
        <button type="button" disabled={busy} onClick={() => void update()} className="inline-flex items-center gap-1 rounded-control border border-info-line bg-surface px-2 py-1 text-xs font-medium text-primary disabled:opacity-50">
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />Update
        </button>
      )}
      {canWrite && error?.blocked && (
        <button type="button" onClick={() => { if (confirm("Update with the responses only? The cleaning steps stay in the history, but the new version will not include them.")) void update(true); }} className="text-xs text-primary underline">Responses only</button>
      )}
      {busy && canWrite && state && <span className="type-caption">Save your unsaved steps first.</span>}
    </div>
  );
}
