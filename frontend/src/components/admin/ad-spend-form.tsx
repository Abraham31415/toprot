"use client";

import { useActionState } from "react";
import { adSpendAction } from "@/app/admin/ad-campaigns/actions";
import type { ActionResult } from "@/lib/admin/auth";
import { buttonCls, inputCls } from "./ui";

/** One small form: pick a source and campaign, type what it cost in US dollars. A blank amount clears it. */
export function AdSpendForm({ sources, campaigns, disabled }: { sources: string[]; campaigns: string[]; disabled: boolean }) {
  const [state, action, pending] = useActionState<ActionResult | undefined, FormData>(adSpendAction, undefined);
  return (
    <form action={action} className="rounded-card border border-line bg-surface p-3">
      <div className="grid gap-2 sm:grid-cols-[1fr_1fr_8rem_auto] sm:items-end">
        <label className="text-xs"><span className="block text-ink-muted">Source</span>
          <input name="source" list="ad-sources" required maxLength={80} defaultValue="google" disabled={disabled} className={inputCls} /></label>
        <label className="text-xs"><span className="block text-ink-muted">Campaign</span>
          <input name="campaign" list="ad-campaigns" required maxLength={80} disabled={disabled} className={inputCls} /></label>
        <label className="text-xs"><span className="block text-ink-muted">Spend (USD)</span>
          <input name="spend" inputMode="decimal" placeholder="50.00" maxLength={12} disabled={disabled} className={inputCls} /></label>
        <button type="submit" disabled={pending || disabled} className={buttonCls}>{pending ? "Saving..." : "Save spend"}</button>
      </div>
      <datalist id="ad-sources">{sources.map((x) => <option key={x} value={x} />)}</datalist>
      <datalist id="ad-campaigns">{campaigns.map((x) => <option key={x} value={x} />)}</datalist>
      {state && <p role={state.ok ? "status" : "alert"} className={`mt-1 text-xs ${state.ok ? "text-success-ink" : "text-danger-ink"}`}>{state.ok ? state.message : state.error}</p>}
    </form>
  );
}
