"use client";

import { useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Paperclip } from "lucide-react";
import { deleteFileAction, finishFileUploadAction, sendAction, startFileUploadAction, statusAction } from "@/app/admin/inbox/actions";
import type { ActionResult } from "@/lib/admin/auth";
import { createClient } from "@/lib/supabase/client";
import { Field, buttonCls, dangerButtonCls, inputCls } from "./ui";

export type AttachableFile = { id: string; name: string; size: number };

const sizeText = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

/** Ticks for the files in Files for emails. Nothing shows when there are none. */
function AttachPicker({ files }: { files: AttachableFile[] }) {
  if (files.length === 0) return null;
  return (
    <fieldset className="space-y-1">
      <legend className="text-sm font-medium text-ink">Attach files <span className="font-normal text-ink-muted">(up to 5, 15 MB together)</span></legend>
      <ul className="flex flex-col gap-1">
        {files.map((f) => (
          <li key={f.id}><label className="inline-flex min-h-9 items-center gap-2 text-sm text-ink">
            <input type="checkbox" name="file" value={f.id} className="h-4 w-4" />
            <Paperclip className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />{f.name} <span className="text-ink-muted">({sizeText(f.size)})</span>
          </label></li>
        ))}
      </ul>
    </fieldset>
  );
}

// Forms for the support inbox: reply, write a new email, and file a conversation. The server says whether the provider accepted the
// email; the form only shows that answer.

function Result({ state }: { state: ActionResult | undefined }) {
  if (!state) return null;
  return <p role={state.ok ? "status" : "alert"} className={`text-sm ${state.ok ? "text-success-ink" : "text-danger-ink"}`}>{state.ok ? state.message : state.error}</p>;
}

const secondaryCls = "h-9 rounded-control border border-line-strong bg-surface px-3 text-sm font-medium text-ink hover:border-primary disabled:opacity-60";

export function ReplyForm({ threadId, to, from, files = [] }: { threadId: string; to: string; from: string; files?: AttachableFile[] }) {
  const [state, action, pending] = useActionState(sendAction, undefined);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state?.ok) form.current?.reset(); }, [state]);
  return (
    <form ref={form} action={action} className="space-y-3">
      <input type="hidden" name="thread" value={threadId} />
      <p className="type-caption">From {from} to <span className="text-ink">{to}</span>. The message you are answering is quoted below your reply.</p>
      <Field label="Reply"><textarea name="body" required maxLength={20000} rows={8} className={`${inputCls} h-auto py-2`} /></Field>
      <AttachPicker files={files} />
      <button type="submit" disabled={pending} className={buttonCls}>{pending ? "Sending..." : "Send reply"}</button>
      <Result state={state} />
    </form>
  );
}

export function ComposeForm({ to, froms, files = [] }: { to: string; froms: { address: string; label: string }[]; files?: AttachableFile[] }) {
  const [state, action, pending] = useActionState(sendAction, undefined);
  return (
    <form action={action} className="space-y-3">
      {froms.length > 1
        ? <Field label="From" hint="Replies to this address come back to this inbox"><select name="from" defaultValue={froms[0].address} className={inputCls}>{froms.map((o) => <option key={o.address} value={o.address}>{o.label}</option>)}</select></Field>
        : <p className="type-caption">From {froms[0]?.label}. Replies come back to this inbox.</p>}
      <Field label="To" hint="One address"><input name="to" type="email" required defaultValue={to} maxLength={254} autoComplete="off" className={inputCls} /></Field>
      <Field label="Subject"><input name="subject" required maxLength={200} className={inputCls} /></Field>
      <Field label="Message"><textarea name="body" required maxLength={20000} rows={12} className={`${inputCls} h-auto py-2`} /></Field>
      <AttachPicker files={files} />
      <button type="submit" disabled={pending} className={buttonCls}>{pending ? "Sending..." : "Send email"}</button>
      <Result state={state} />
    </form>
  );
}

const LABEL: Record<string, string> = { open: "Reopen", closed: "Close", spam: "Mark as spam", unread: "Mark as unread" };

export function StatusButtons({ threadId, status }: { threadId: string; status: string }) {
  const [state, action, pending] = useActionState(statusAction, undefined);
  const choices = status === "open" ? ["closed", "spam", "unread"] : status === "closed" ? ["open", "spam"] : ["open"];
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="thread" value={threadId} />
      {choices.map((c) => <button key={c} type="submit" name="status" value={c} disabled={pending} className={secondaryCls}>{c === "open" && status === "spam" ? "Not spam" : LABEL[c]}</button>)}
      <Result state={state} />
    </form>
  );
}

/** Adds a file for emails: the browser uploads it to storage with a signed address, then the server checks it. */
export function FileUploadForm({ accept }: { accept: string }) {
  const router = useRouter();
  const [state, setState] = useState<ActionResult | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  async function upload(e: FormEvent) {
    e.preventDefault();
    const file = input.current?.files?.[0];
    if (!file) { setState({ ok: false, error: "Choose a file." }); return; }
    setBusy(true); setState(undefined);
    try {
      const start = await startFileUploadAction({ name: file.name, size: file.size });
      if (!start.ok) { setState(start); return; }
      const { error } = await createClient().storage.from("support-files").uploadToSignedUrl(start.path, start.token, file, { contentType: file.type || undefined });
      if (error) { setState({ ok: false, error: "The upload did not finish. Check the connection and try again." }); return; }
      const done = await finishFileUploadAction(start.id);
      setState(done);
      if (done.ok) { if (input.current) input.current.value = ""; router.refresh(); }
    } catch {
      setState({ ok: false, error: "The upload did not finish. Check the connection and try again." });
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={upload} className="space-y-3">
      <Field label="File" hint="Up to 10 MB: PDF, image, Word, Excel, PowerPoint, text or CSV"><input ref={input} type="file" accept={accept} required className="block w-full text-sm text-ink file:mr-3 file:h-9 file:rounded-control file:border file:border-line-strong file:bg-surface file:px-3 file:text-sm file:font-medium" /></Field>
      <button type="submit" disabled={busy} className={buttonCls}>{busy ? "Uploading..." : "Add file"}</button>
      <Result state={state} />
    </form>
  );
}

export function DeleteFileButton({ id, name }: { id: string; name: string }) {
  const [state, action, pending] = useActionState(deleteFileAction, undefined);
  return (
    <form action={action} className="flex flex-col items-end gap-1">
      <input type="hidden" name="file" value={id} />
      <button type="submit" disabled={pending} aria-label={`Remove ${name}`} className={`${dangerButtonCls} px-3`}>{pending ? "Removing..." : "Remove"}</button>
      {state && !state.ok && <Result state={state} />}
    </form>
  );
}
