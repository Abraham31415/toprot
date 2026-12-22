"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { responsesToDatasetAction } from "./dataset-actions";

/** "Send to Data Studio" for a form's responses (PR 23), with the result and a link to the dataset. */
export function ToDatasetButton({ studyId, formId, datasetId }: { studyId: string; formId: string; datasetId: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string; id?: string } | null>(null);
  const [blocked, setBlocked] = useState(false);
  const run = (fresh = false) => start(async () => {
    const r = await responsesToDatasetAction(studyId, formId, { fresh });
    setBlocked(!!r.cleaningBlocked);
    if (r.error) { setMsg({ ok: false, text: r.error }); return; }
    setMsg({ ok: true, text: updateText(r), id: r.datasetId });
    router.refresh();
  });
  const id = msg?.id ?? datasetId;
  return (
    <span className="flex flex-col items-end gap-1">
      <button type="button" onClick={() => run()} disabled={pending} className="rounded-md border border-navy/25 px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt disabled:opacity-50">
        {pending ? "Converting..." : datasetId ? "Update dataset" : "Send to Data Studio"}
      </button>
      {msg && <span role={msg.ok ? "status" : "alert"} className={`max-w-xs text-right text-xs ${msg.ok ? "text-green-800" : "text-red-600"}`}>{msg.text}</span>}
      {blocked && (
        <button type="button" onClick={() => { if (confirm("Update with the responses only? The cleaning steps stay in the dataset's history, but the new version will not include them.")) run(true); }} disabled={pending} className="text-xs text-cobalt underline disabled:opacity-50">
          Update with responses only
        </button>
      )}
      {id && <Link href={`/studies/${studyId}/data/${id}`} className="text-xs text-cobalt underline">Open the dataset</Link>}
    </span>
  );
}

/** What an update did, in one line: responses, cleaning applied again, linked variables and results now on older data. */
export function updateText(r: { rows?: number; linked?: number; reapplied?: number; staleResults?: number }): string {
  const parts = [`${r.rows} response${r.rows === 1 ? "" : "s"} in the dataset`];
  if (r.reapplied) parts.push(`${r.reapplied} cleaning step${r.reapplied === 1 ? "" : "s"} applied again`);
  if (r.linked) parts.push(`${r.linked} protocol variable${r.linked === 1 ? "" : "s"} linked`);
  let text = `${parts.join("; ")}.`;
  if (r.staleResults) text += ` ${r.staleResults} saved result${r.staleResults === 1 ? " uses" : "s use"} the earlier data: re-run ${r.staleResults === 1 ? "it" : "them"} in Data Studio.`;
  return text;
}
