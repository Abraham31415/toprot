"use client";

import { useActionState } from "react";
import { campaignStateAction, createCampaignAction, sendNowAction, startCampaignAction } from "@/app/admin/leads/campaigns/actions";
import type { ActionResult } from "@/lib/admin/auth";
import { Field, buttonCls, dangerButtonCls, inputCls } from "./ui";

// Forms for outreach campaigns. The server re-checks everything.

function Result({ state }: { state: ActionResult | undefined }) {
  if (!state) return null;
  return <p role={state.ok ? "status" : "alert"} className={`text-sm ${state.ok ? "text-success-ink" : "text-danger-ink"}`}>{state.ok ? state.message : state.error}</p>;
}
const secondaryCls = "h-9 rounded-control border border-line-strong bg-surface px-3 text-sm font-medium text-ink hover:border-primary disabled:opacity-60";

export function NewCampaignForm() {
  const [state, action, pending] = useActionState(createCampaignAction, undefined);
  return (
    <form action={action} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name"><input name="name" required maxLength={120} className={inputCls} placeholder="Uganda postgraduates, January" /></Field>
        <Field label="Country (optional)"><input name="country" maxLength={2} className={`${inputCls} w-24 uppercase`} placeholder="UG" /></Field>
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="follow_up" defaultChecked className="h-4 w-4" />Send the follow-up to people who have not replied</label>
      <div className="flex flex-wrap items-center gap-3"><button type="submit" disabled={pending} className={buttonCls}>Create campaign</button><Result state={state} /></div>
    </form>
  );
}

export function StartCampaignForm({ id, audience }: { id: string; audience: number }) {
  const [state, action, pending] = useActionState(startCampaignAction, undefined);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="id" value={id} /><input type="hidden" name="expected" value={audience} />
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="confirm" required className="mt-0.5 h-4 w-4" />
        Send the approved first email to these {audience.toLocaleString("en-GB")} people, within the daily limit.</label>
      <div className="flex flex-wrap items-center gap-3"><button type="submit" disabled={pending || audience === 0} className={buttonCls}>{pending ? "Starting…" : "Start sending"}</button><Result state={state} /></div>
    </form>
  );
}

export function SendNowForm() {
  const [state, action, pending] = useActionState(sendNowAction, undefined);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <button type="submit" disabled={pending} className={secondaryCls}>{pending ? "Sending…" : "Send what is due now"}</button>
      <Result state={state} />
    </form>
  );
}

export function CampaignStateForm({ id, status }: { id: string; status: string }) {
  const [state, action, pending] = useActionState(campaignStateAction, undefined);
  return (
    <div className="flex flex-wrap items-center gap-3">
      {status === "sending" && <form action={action}><input type="hidden" name="id" value={id} /><input type="hidden" name="action" value="pause" /><button type="submit" disabled={pending} className={secondaryCls}>Pause</button></form>}
      {status === "paused" && <form action={action}><input type="hidden" name="id" value={id} /><input type="hidden" name="action" value="resume" /><button type="submit" disabled={pending} className={secondaryCls}>Resume</button></form>}
      {["draft", "sending", "paused"].includes(status) && <form action={action}><input type="hidden" name="id" value={id} /><input type="hidden" name="action" value="cancel" /><button type="submit" disabled={pending} className={dangerButtonCls}>Cancel campaign</button></form>}
      <Result state={state} />
    </div>
  );
}
