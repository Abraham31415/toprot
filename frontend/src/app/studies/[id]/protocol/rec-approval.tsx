"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BadgeCheck } from "lucide-react";
import { Hint } from "@/components/ds/hint";
import { createClient } from "@/lib/supabase/client";
import type { ProtocolVersionRow } from "@/lib/protocol/types";
import { REC_LETTER_MAX_BYTES, REC_LETTER_TYPES, REC_REFERENCE_MAX, checkRecDate, recLetterPath, recSummary } from "@/lib/protocol/rec";
import { clearRecApproval, markRecApproval, recLetterUrl } from "./rec-actions";

/**
 * The "REC approved" mark (reorganisation plan, PR 15). The REC is outside ToProt; once it approves the protocol, the owner marks the
 * version here with the date, and if they want the reference number and the letter. Marking a draft also locks it.
 */
export function RecApproval({ studyId, version, isOwner }: { studyId: string; version: ProtocolVersionRow; isOwner: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState("");
  const [reference, setReference] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const summary = recSummary(version);

  const save = () => {
    const dateError = checkRecDate(date);
    if (dateError) { setError(dateError); return; }
    if (file && !REC_LETTER_TYPES[file.type]) { setError("Attach the letter as a PDF, JPG or PNG."); return; }
    if (file && file.size > REC_LETTER_MAX_BYTES) { setError("The letter must be under 10 MB."); return; }
    setError(null);
    start(async () => {
      let letterPath: string | null = null;
      if (file) {
        const path = recLetterPath(studyId, version.id, crypto.randomUUID(), file.type);
        const { error: upErr } = path ? await createClient().storage.from("protocol-outputs").upload(path, file, { contentType: file.type, upsert: false }) : { error: true };
        if (upErr) { setError("The letter could not be uploaded. Try again, or save the mark without it."); return; }
        letterPath = path;
      }
      const r = await markRecApproval(studyId, version.id, { date, reference, letterPath });
      if (r.error) { setError(r.error); return; }
      setOpen(false);
      router.refresh();
    });
  };

  const viewLetter = () => start(async () => {
    const r = await recLetterUrl(studyId, version.id);
    if (r.url) window.open(r.url, "_blank", "noopener"); else setError(r.error ?? "The letter could not be opened.");
  });

  const remove = () => {
    if (!window.confirm("Remove the REC approval mark? The version stays locked.")) return;
    start(async () => {
      const r = await clearRecApproval(studyId, version.id);
      if (r.error) setError(r.error); else router.refresh();
    });
  };

  if (summary) {
    return (
      <div className="mt-3 flex flex-col gap-1 border-t border-green-200 pt-3 text-sm">
        <p className="flex items-center gap-1.5 font-medium text-green-900"><BadgeCheck className="h-4 w-4" aria-hidden="true" />{summary}</p>
        <div className="flex flex-wrap gap-3 text-xs">
          {version.rec_letter_path && <button type="button" onClick={viewLetter} disabled={pending} className="text-cobalt underline">View approval letter</button>}
          {isOwner && <button type="button" onClick={remove} disabled={pending} className="text-navy/60 underline">Remove mark</button>}
        </div>
        {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
      </div>
    );
  }
  if (!isOwner || version.status === "superseded") return null;

  return (
    <div className={`mt-3 flex flex-col gap-2 border-t pt-3 text-sm ${version.status === "registered" ? "border-green-200" : "border-line"}`}>
      {!open ? (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setOpen(true)} className="rounded-lg border border-line bg-white px-3 py-1.5 text-sm font-medium text-navy hover:bg-navy/5">
            Mark REC approved
          </button>
          <Hint>
            <p>After the research ethics committee approves your protocol, record it here with the date on the approval letter. The reference number and the letter are optional.</p>
            <p>The mark locks this version. A change after approval is an amendment, which needs its own approval and mark. It also ticks Ethics approved in Milestones.</p>
          </Hint>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <label className="flex flex-col gap-1 text-xs font-medium text-navy/80">
            Approval date
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-full max-w-xs rounded-lg border border-line px-3 py-2 text-sm text-navy" />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-navy/80">
            Reference number (optional)
            <input type="text" value={reference} maxLength={REC_REFERENCE_MAX} onChange={(e) => setReference(e.target.value)} className="w-full max-w-xs rounded-lg border border-line px-3 py-2 text-sm text-navy" />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-navy/80">
            Approval letter (optional, PDF, JPG or PNG)
            <input type="file" accept="application/pdf,image/jpeg,image/png" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-xs" />
          </label>
          {version.status === "draft" && <p className="text-xs text-amber-800">Saving the mark also locks this version.</p>}
          {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
          <div className="flex gap-2">
            <button type="button" onClick={save} disabled={pending} className="rounded-lg bg-cobalt px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
              {pending ? "Saving..." : "Save mark"}
            </button>
            <button type="button" onClick={() => { setOpen(false); setError(null); }} className="rounded-lg border border-line px-3 py-1.5 text-sm text-navy/75">Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}
