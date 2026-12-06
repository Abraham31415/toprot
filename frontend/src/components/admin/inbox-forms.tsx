"use client";

import { useActionState, useEffect, useRef } from "react";
import { sendAction, statusAction } from "@/app/admin/inbox/actions";
import type { ActionResult } from "@/lib/admin/auth";
import { Field, buttonCls, inputCls } from "./ui";

// Forms for the support inbox: reply, write a new email, and file a conversation. The server says whether the provider accepted the
// email; the form only shows that answer.

function Result({ state }: { state: ActionResult | undefined }) {
  if (!state) return null;
  return <p role={state.ok ? "status" : "alert"} className={`text-sm ${state.ok ? "text-success-ink" : "text-danger-ink"}`}>{state.ok ? state.message : state.error}</p>;
}

const secondaryCls = "h-9 rounded-control border border-line-strong bg-surface px-3 text-sm font-medium text-ink hover:border-primary disabled:opacity-60";

export function ReplyForm({ threadId, to, from }: { threadId: string; to: string; from: string }) {
  const [state, action, pending] = useActionState(sendAction, undefined);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state?.ok) form.current?.reset(); }, [state]);
  return (
    <form ref={form} action={action} className="space-y-3">
      <input type="hidden" name="thread" value={threadId} />
      <p className="type-caption">From {from} to <span className="text-ink">{to}</span>. The message you are answering is quoted below your reply.</p>
      <Field label="Reply"><textarea name="body" required maxLength={20000} rows={8} className={`${inputCls} h-auto py-2`} /></Field>
      <button type="submit" disabled={pending} className={buttonCls}>{pending ? "Sending..." : "Send reply"}</button>
      <Result state={state} />
    </form>
  );
}

export function ComposeForm({ to, froms }: { to: string; froms: { address: string; label: string }[] }) {
  const [state, action, pending] = useActionState(sendAction, undefined);
  return (
    <form action={action} className="space-y-3">
      {froms.length > 1
        ? <Field label="From" hint="Replies to this address come back to this inbox"><select name="from" defaultValue={froms[0].address} className={inputCls}>{froms.map((o) => <option key={o.address} value={o.address}>{o.label}</option>)}</select></Field>
        : <p className="type-caption">From {froms[0]?.label}. Replies come back to this inbox.</p>}
      <Field label="To" hint="One address"><input name="to" type="email" required defaultValue={to} maxLength={254} autoComplete="off" className={inputCls} /></Field>
      <Field label="Subject"><input name="subject" required maxLength={200} className={inputCls} /></Field>
      <Field label="Message"><textarea name="body" required maxLength={20000} rows={12} className={`${inputCls} h-auto py-2`} /></Field>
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
