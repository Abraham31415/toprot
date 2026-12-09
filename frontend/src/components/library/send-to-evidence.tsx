"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { TableProperties } from "lucide-react";
import { sendToEvidence } from "@/app/library/evidence-actions";
import { EVIDENCE_COLUMNS, type EvidenceColumn } from "@/lib/evidence/model";

/**
 * "Add to evidence notes" for one passage of a PDF that is linked to a study reference. The server checks the passage is on that PDF page
 * before adding it, with its page number, to the chosen column of the reference's row in the evidence table.
 */
export function SendToEvidence({ documentId, page, quote, note, defaultColumn = "findings" }: { documentId: string; page: number; quote: string; note?: string | null; defaultColumn?: EvidenceColumn }) {
  const [open, setOpen] = useState(false);
  const [column, setColumn] = useState<EvidenceColumn>(defaultColumn);
  const [result, setResult] = useState<{ ok: boolean; text: string; studyId?: string } | null>(null);
  const [pending, start] = useTransition();
  const send = () => start(async () => {
    const r = await sendToEvidence(documentId, { page, quote, note, column });
    setResult(r.ok ? { ok: true, text: `Added to ${r.column}.`, studyId: r.studyId } : { ok: false, text: r.error });
  });

  if (result?.ok) return <span className="mt-1 block text-xs text-teal-ink" role="status">{result.text} <Link className="text-cobalt underline" href={`/studies/${result.studyId}/evidence`}>Evidence table</Link></span>;
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="mt-1 inline-flex items-center gap-1 text-xs text-cobalt underline"><TableProperties className="h-3 w-3" aria-hidden="true" /> Add to evidence notes</button>;
  const id = `ev-${documentId}-${page}-${quote.length}`;
  return (
    <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs not-italic">
      <label htmlFor={id} className="text-navy/70">Column</label>
      <select id={id} value={column} onChange={(e) => setColumn(e.target.value as EvidenceColumn)} className="rounded border border-navy/25 bg-white px-1.5 py-1 text-xs text-navy">
        {EVIDENCE_COLUMNS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
      </select>
      <button type="button" disabled={pending} onClick={send} className="rounded bg-cobalt px-2 py-1 font-medium text-white hover:bg-cobalt-dark disabled:opacity-50">{pending ? "Adding..." : "Add"}</button>
      <button type="button" onClick={() => { setOpen(false); setResult(null); }} className="text-navy/60 underline">Cancel</button>
      {result && !result.ok && <span role="alert" className="block w-full text-red-700">{result.text}</span>}
    </span>
  );
}
