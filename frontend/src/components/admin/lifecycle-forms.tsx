"use client";

import { useActionState } from "react";
import { runNowAction, saveTemplateAction, switchAction, testTemplateAction } from "@/app/admin/automatic-email/actions";
import type { ActionResult } from "@/lib/admin/auth";
import { Field, buttonCls, dangerButtonCls, inputCls } from "./ui";

// Forms for automatic email. The server re-checks everything; these only collect the choice and show the server's answer.

function Result({ state }: { state: ActionResult | undefined }) {
  if (!state) return null;
  return <p role={state.ok ? "status" : "alert"} className={`text-sm ${state.ok ? "text-success-ink" : "text-danger-ink"}`}>{state.ok ? state.message : state.error}</p>;
}

const secondaryCls = "h-9 rounded-control border border-line-strong bg-surface px-3 text-sm font-medium text-ink hover:border-primary disabled:opacity-60";

export function SwitchForm({ emailKey, enabled, name }: { emailKey: string; enabled: boolean; name: string }) {
  const [state, action, pending] = useActionState(switchAction, undefined);
  return (
    <form action={action} className="space-y-2"
      onSubmit={(e) => { if (!window.confirm(enabled ? `Switch off "${name}"? Nobody gets it until it is switched on again.` : `Switch on "${name}"? From now on it goes to everyone who qualifies, automatically.`)) e.preventDefault(); }}>
      <input type="hidden" name="key" value={emailKey} />
      <input type="hidden" name="enabled" value={enabled ? "off" : "on"} />
      <button type="submit" disabled={pending} className={enabled ? dangerButtonCls : buttonCls}>{pending ? "Saving..." : enabled ? "Switch off" : "Switch on"}</button>
      <Result state={state} />
    </form>
  );
}

export function TestForm({ emailKey, to }: { emailKey: string; to: string }) {
  const [state, action, pending] = useActionState(testTemplateAction, undefined);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="key" value={emailKey} />
      <button type="submit" disabled={pending} className={secondaryCls}>{pending ? "Sending test..." : `Send a test to ${to}`}</button>
      <Result state={state} />
    </form>
  );
}

export function TemplateForm({ emailKey, subject, body, placeholders }: { emailKey: string; subject: string; body: string; placeholders: string[] }) {
  const [state, action, pending] = useActionState(saveTemplateAction, undefined);
  return (
    <form action={action} className="max-w-3xl space-y-4">
      <input type="hidden" name="key" value={emailKey} />
      <Field label="Subject"><input name="subject" required maxLength={200} defaultValue={subject} className={inputCls} /></Field>
      <Field label="Message" hint={`Plain text. This email can use ${placeholders.map((p) => `{${p}}`).join(", ")}. A line whose placeholder has no value for a person is left out.`}>
        <textarea name="body" required maxLength={20000} rows={18} defaultValue={body} className={`${inputCls} h-auto py-2 font-mono text-[13px]`} />
      </Field>
      <button type="submit" disabled={pending} className={buttonCls}>{pending ? "Saving..." : "Save wording"}</button>
      <Result state={state} />
    </form>
  );
}

export function RunNowForm() {
  const [state, action, pending] = useActionState(runNowAction, undefined);
  return (
    <form action={action} className="space-y-2">
      <button type="submit" disabled={pending} className={secondaryCls}>{pending ? "Sending..." : "Send due emails now"}</button>
      <Result state={state} />
    </form>
  );
}
