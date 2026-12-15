"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition } from "react";
import { Trash2, X } from "lucide-react";
import { Button } from "@/components/ds";
import { deleteProjectForever, moveProjectToTrash, type TrashResult } from "@/app/studies/trash-actions";

const field = "min-h-11 w-full rounded-control border border-line-strong bg-surface px-3 text-sm text-ink focus:border-primary";
const danger = "inline-flex min-h-9 items-center gap-2 rounded-control bg-danger-ink px-3 text-sm font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:bg-disabled-bg disabled:text-disabled-ink";

export function Notice({ result }: { result: TrashResult | null }) {
  return (
    <div role="status" aria-live="polite" className="empty:hidden">
      {result?.error && <p className="rounded-control border border-danger-line bg-danger-bg p-3 text-sm text-danger-ink">{result.error}</p>}
      {result?.message && !result.error && <p className="rounded-control border border-line bg-surface-soft p-3 text-sm text-ink">{result.message}</p>}
    </div>
  );
}

/** Type the title, then delete for good. Used in the project's delete dialog and in Trash. */
export function PermanentDeleteForm({ studyId, title, pending, onSubmit }: {
  studyId: string; title: string; pending: boolean; onSubmit: (run: () => Promise<TrashResult>) => void;
}) {
  const id = useId();
  const [typed, setTyped] = useState("");
  const matches = typed.trim() === title.trim();
  return (
    <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); if (matches) onSubmit(() => deleteProjectForever(studyId, typed)); }}>
      <label htmlFor={id} className="text-sm font-medium">Type <span className="break-words font-semibold">{title}</span> to confirm</label>
      <input id={id} autoComplete="off" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} className={field} />
      <div><button type="submit" disabled={pending || !matches} className={danger}><Trash2 className="h-4 w-4" aria-hidden="true" />Delete permanently</button></div>
    </form>
  );
}

/** The owner's "Delete" button in the project header, and its dialog: move to Trash, or delete permanently. */
export function DeleteProjectDialog({ studyId, title, memberCount }: { studyId: string; title: string; memberCount: number }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const [result, setResult] = useState<TrashResult | null>(null);
  const [pending, start] = useTransition();
  const ids = { title: useId() };

  const open = () => { setResult(null); dialog.current?.showModal(); };
  const close = () => { dialog.current?.close(); opener.current?.focus(); };
  const run = (fn: () => Promise<TrashResult>) => start(async () => {
    const r = await fn();
    setResult(r);
    if (!r.error) router.push("/dashboard");
  });

  return (
    <>
      <button ref={opener} type="button" onClick={open} aria-label="Delete project" title="Delete project" className="inline-flex min-h-9 items-center rounded-control border border-line-strong bg-surface px-2.5 text-ink-soft hover:border-danger-line hover:text-danger-ink">
        <Trash2 className="h-4 w-4" aria-hidden="true" />
      </button>

      <dialog ref={dialog} aria-labelledby={ids.title} onClick={(e) => { if (e.target === dialog.current) close(); }} className="m-auto w-[min(32rem,calc(100vw-2rem))] max-h-[calc(100vh-2rem)] overflow-y-auto rounded-card border border-line bg-surface p-0 text-ink shadow-raised backdrop:bg-ink/40">
        <div className="flex items-start justify-between gap-4 border-b border-line p-5">
          <h2 id={ids.title} className="min-w-0 break-words text-lg font-semibold text-ink">Delete {title}?</h2>
          <button type="button" onClick={close} aria-label="Close" className="rounded-control p-2 text-ink-soft hover:bg-hover hover:text-ink"><X className="h-5 w-5" aria-hidden="true" /></button>
        </div>

        <div className="flex flex-col gap-6 p-5">
          <Notice result={result} />
          {memberCount > 0 && (
            <p className="text-sm text-ink-soft">The {memberCount === 1 ? "person" : `${memberCount} people`} you shared it with will lose access and get a notice.</p>
          )}

          <section aria-labelledby={`${ids.title}-trash`} className="flex flex-col gap-2">
            <h3 id={`${ids.title}-trash`} className="type-eyebrow">Move to Trash</h3>
            <p className="text-sm text-ink-soft">You can restore it from Trash on your dashboard for 30 days. After that it is deleted for good.</p>
            <div><Button variant="secondary" size="sm" loading={pending} onClick={() => run(() => moveProjectToTrash(studyId))}><Trash2 className="h-4 w-4" aria-hidden="true" />Move to Trash</Button></div>
          </section>

          <section aria-labelledby={`${ids.title}-forever`} className="flex flex-col gap-2 border-t border-line pt-5">
            <h3 id={`${ids.title}-forever`} className="type-eyebrow">Delete permanently</h3>
            <p className="text-sm text-danger-ink">Deletes the protocol, data, documents, manuscripts and history now. This cannot be undone.</p>
            <PermanentDeleteForm studyId={studyId} title={title} pending={pending} onSubmit={run} />
          </section>
        </div>
      </dialog>
    </>
  );
}
