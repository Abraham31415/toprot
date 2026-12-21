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
  const run = () => start(async () => {
    const r = await responsesToDatasetAction(studyId, formId);
    if (r.error) { setMsg({ ok: false, text: r.error }); return; }
    setMsg({ ok: true, text: `${r.rows} response${r.rows === 1 ? "" : "s"} in the dataset${r.linked ? `; ${r.linked} protocol variable${r.linked === 1 ? "" : "s"} linked` : ""}.`, id: r.datasetId });
    router.refresh();
  });
  const id = msg?.id ?? datasetId;
  return (
    <span className="flex flex-col items-end gap-1">
      <button type="button" onClick={run} disabled={pending} className="rounded-md border border-navy/25 px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt disabled:opacity-50">
        {pending ? "Converting..." : datasetId ? "Update dataset" : "Send to Data Studio"}
      </button>
      {msg && <span role={msg.ok ? "status" : "alert"} className={`text-xs ${msg.ok ? "text-green-800" : "text-red-600"}`}>{msg.text}</span>}
      {id && <Link href={`/studies/${studyId}/data/${id}`} className="text-xs text-cobalt underline">Open the dataset</Link>}
    </span>
  );
}
