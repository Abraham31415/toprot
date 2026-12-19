"use client";

import { useActionState } from "react";
import { decideDraftAction, editDraftAction, writeDraftAction, writeDraftsAction } from "@/app/admin/leads/drafts/actions";
import type { ActionResult } from "@/lib/admin/auth";
import { Field, buttonCls, dangerButtonCls, inputCls } from "./ui";

// Forms for Claude's outreach drafts. The server re-checks everything; nothing here sends email.

function Result({ state }: { state: ActionResult | undefined }) {
  if (!state) return null;
  return <p role={state.ok ? "status" : "alert"} className={`text-sm ${state.ok ? "text-success-ink" : "text-danger-ink"}`}>{state.ok ? state.message : state.error}</p>;
}
const secondaryCls = "h-9 rounded-control border border-line-strong bg-surface px-3 text-sm font-medium text-ink hover:border-primary disabled:opacity-60";
const areaCls = "w-full rounded-control border border-line-strong bg-surface px-2.5 py-2 text-sm text-ink outline-none focus:border-primary focus:ring-2 focus:ring-primary/25";

export function WriteDraftsForm({ ready }: { ready: number }) {
  const [state, action, pending] = useActionState(writeDraftsAction, undefined);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <button type="submit" disabled={pending || ready === 0} className={buttonCls}>{pending ? "Writing…" : `Write drafts for ${Math.min(ready, 5)} leads`}</button>
      <Result state={state} />
    </form>
  );
}

export function WriteDraftForm({ leadId, again = false }: { leadId: string; again?: boolean }) {
  const [state, action, pending] = useActionState(writeDraftAction, undefined);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="lead" value={leadId} />
      <button type="submit" disabled={pending} className={secondaryCls}>{pending ? "Writing…" : again ? "Write a new draft" : "Write a draft with Claude"}</button>
      <Result state={state} />
    </form>
  );
}

export type DraftFields = { id: string; subject: string; body: string; follow_up_subject: string; follow_up_body: string };

export function EditDraftForm({ leadId, draft }: { leadId: string; draft: DraftFields }) {
  const [state, action, pending] = useActionState(editDraftAction, undefined);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="draft" value={draft.id} /><input type="hidden" name="lead" value={leadId} />
      <Field label="Subject"><input name="subject" required maxLength={200} defaultValue={draft.subject} className={inputCls} /></Field>
      <Field label="First email"><textarea name="body" required rows={10} maxLength={5000} defaultValue={draft.body} className={areaCls} /></Field>
      <Field label="Follow-up subject"><input name="follow_up_subject" required maxLength={200} defaultValue={draft.follow_up_subject} className={inputCls} /></Field>
      <Field label="Follow-up"><textarea name="follow_up_body" required rows={6} maxLength={5000} defaultValue={draft.follow_up_body} className={areaCls} /></Field>
      <div className="flex flex-wrap items-center gap-3"><button type="submit" disabled={pending} className={secondaryCls}>Save changes</button><Result state={state} /></div>
    </form>
  );
}

export function DecideDraftForm({ leadId, draftId, approved }: { leadId: string; draftId: string; approved: boolean }) {
  const [state, action, pending] = useActionState(decideDraftAction, undefined);
  const [rState, rAction, rPending] = useActionState(decideDraftAction, undefined);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {!approved && (
        <form action={action} className="space-y-2">
          <input type="hidden" name="draft" value={draftId} /><input type="hidden" name="lead" value={leadId} /><input type="hidden" name="decision" value="approve" />
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="checked" required className="mt-0.5 h-4 w-4" />I checked every statement about this person against the facts and links.</label>
          <div className="flex flex-wrap items-center gap-3"><button type="submit" disabled={pending} className={buttonCls}>Approve</button><Result state={state} /></div>
        </form>
      )}
      <form action={rAction} className="space-y-2">
        <input type="hidden" name="draft" value={draftId} /><input type="hidden" name="lead" value={leadId} /><input type="hidden" name="decision" value="reject" />
        <Field label="Why reject (optional)"><input name="reason" maxLength={500} className={inputCls} /></Field>
        <div className="flex flex-wrap items-center gap-3"><button type="submit" disabled={rPending} className={dangerButtonCls}>Reject</button><Result state={rState} /></div>
      </form>
    </div>
  );
}
