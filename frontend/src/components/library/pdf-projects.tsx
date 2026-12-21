"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { filePdf, setFilingReference, setFilingShared, unfilePdf } from "@/app/library/actions";
import { Hint } from "@/components/ds/hint";

export type ReaderFiling = { studyId: string; title: string; referenceId: string | null; shared: boolean };
export type FilingReference = { id: string; study_id: string; title: string; year: number | null };

const field = "w-full min-w-0 rounded-md border border-navy/25 bg-white px-3 py-2 text-sm text-navy outline-none focus:border-cobalt focus:ring-2 focus:ring-cobalt/20";
const btn = "inline-flex items-center gap-1.5 rounded-md border border-navy/25 px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt disabled:opacity-50";

/**
 * The projects a PDF is filed under, like folders (reorganisation plan, PR 8). Owner only. Filing adds the paper to that project's
 * References without making a duplicate; each project has its own reference link and its own sharing choice.
 */
export function PdfProjects({ documentId, filings, studies, references }: {
  documentId: string; filings: ReaderFiling[]; studies: { id: string; title: string }[]; references: FilingReference[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [pick, setPick] = useState("");
  const filed = new Set(filings.map((f) => f.studyId));
  const unfiled = studies.filter((s) => !filed.has(s.id));

  const run = (fn: () => Promise<{ error?: string; note?: string }>, ok?: string) => start(async () => {
    setMessage(null);
    const r = await fn();
    setMessage(r.error ?? r.note ?? ok ?? null);
    if (!r.error) router.refresh();
  });

  return (
    <div className="rounded-md border border-line bg-white p-3">
      <h2 className="text-sm font-semibold text-navy">Projects</h2>
      <Hint className="mt-1" label="How filing works">
        <p>File this paper under one or more of your projects, like folders. Filing adds it to that project&apos;s References without making a duplicate. The PDF is stored once and counts once toward your library.</p>
        <p>Sharing is set per project: everyone on that project can then read the PDF and your highlights and notes, and editors can quote it in the evidence table. Share only papers you are allowed to share.</p>
      </Hint>
      {studies.length === 0 ? (
        <p className="mt-2 text-xs text-navy/60">Create a project first to file this paper under it.</p>
      ) : (
        <div className="mt-2 space-y-3">
          {filings.length === 0 && <p className="text-xs text-navy/60">Not filed under a project yet.</p>}
          {filings.map((f) => {
            const refs = references.filter((r) => r.study_id === f.studyId);
            return (
              <div key={f.studyId} className="space-y-2 rounded-md border border-line p-2">
                <div className="flex items-start justify-between gap-2">
                  <Link href={`/studies/${f.studyId}/references`} className="min-w-0 break-words text-xs font-medium text-cobalt hover:underline">{f.title}</Link>
                  <button type="button" disabled={pending} onClick={() => run(() => unfilePdf(documentId, f.studyId), "Taken out of the project. Its reference stays in References.")} className="shrink-0 text-xs text-navy/60 underline disabled:opacity-50">Remove</button>
                </div>
                <label className="block text-xs font-medium text-navy">Reference in this project
                  <select className={`${field} mt-1`} value={f.referenceId ?? ""} disabled={pending} onChange={(e) => run(() => setFilingReference(documentId, f.studyId, e.target.value || null), "Reference changed.")}>
                    <option value="">None</option>
                    {refs.map((r) => <option key={r.id} value={r.id}>{r.title}{r.year ? ` (${r.year})` : ""}</option>)}
                  </select>
                </label>
                <label className="flex items-start gap-2 text-xs text-navy">
                  <input type="checkbox" className="mt-0.5" checked={f.shared} disabled={pending}
                    onChange={(e) => { const on = e.target.checked; run(() => setFilingShared(documentId, f.studyId, on), on ? "Shared with this project's team." : "No longer shared with this project's team."); }} />
                  <span>Share with this project&apos;s team</span>
                </label>
              </div>
            );
          })}
          {unfiled.length > 0 && (
            <div className="flex flex-wrap items-end gap-2">
              <label className="min-w-0 flex-1 text-xs font-medium text-navy">File under a project
                <select className={`${field} mt-1`} value={pick} disabled={pending} onChange={(e) => setPick(e.target.value)}>
                  <option value="">Choose a project</option>
                  {unfiled.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
                </select>
              </label>
              <button type="button" disabled={pending || !pick} onClick={() => { const id = pick; setPick(""); run(() => filePdf(documentId, id)); }} className={btn}>File</button>
            </div>
          )}
        </div>
      )}
      {message && <p role="status" className="mt-2 text-xs text-navy/80">{message}</p>}
    </div>
  );
}
