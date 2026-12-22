"use client";

import { useActionState } from "react";
import { findAction, type FindState } from "@/app/admin/leads/find/actions";
import { Field, buttonCls, inputCls } from "./ui";

// The Find leads form. "Preview" shows what a search would add; "Import" sends the same choices back and the server searches again.

const secondaryCls = "h-9 rounded-control border border-line-strong bg-surface px-3 text-sm font-medium text-ink hover:border-primary disabled:opacity-60";

export function FindLeadsForm({ countries, maxPapers }: { countries: { code: string; name: string }[]; maxPapers: number }) {
  const [state, action, pending] = useActionState<FindState | undefined, FormData>(findAction, undefined);
  const year = new Date().getUTCFullYear();
  const p = state?.ok ? state.params : undefined;
  const preview = state?.ok ? state.preview : undefined;
  const key = p ? `${p.country}-${p.topic}-${p.since}-${p.max}` : "new";
  return (
    <form key={key} action={action} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Country">
          <select name="country" required defaultValue={p?.country ?? countries[0]?.code} className={inputCls}>
            {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
          </select>
        </Field>
        <Field label="Research topic"><input name="topic" required minLength={3} maxLength={120} defaultValue={p?.topic} placeholder="glaucoma" className={inputCls} /></Field>
        <Field label="Papers published since">
          <select name="since" defaultValue={p?.since ?? year - 2} className={inputCls}>
            {[0, 1, 2, 3, 5].map((k) => <option key={k} value={year - k}>{year - k}</option>)}
          </select>
        </Field>
        <Field label="Papers to read">
          <select name="max" defaultValue={p?.max ?? Math.min(200, maxPapers)} className={inputCls}>
            {[100, 200, 500, 1000].filter((m) => m <= maxPapers).map((m) => <option key={m} value={m}>{m.toLocaleString("en-GB")}</option>)}
          </select>
        </Field>
      </div>

      {preview && (
        <div className="rounded-card border border-line bg-surface p-3 text-sm">
          <p className="font-medium">{preview.new.toLocaleString("en-GB")} new authors with a published address</p>
          <p className="type-caption mt-1">
            From {preview.papers.toLocaleString("en-GB")} papers. Already in the list: {preview.known.toLocaleString("en-GB")}. Suppressed: {preview.suppressed.toLocaleString("en-GB")}. Already ToProt users: {preview.users.toLocaleString("en-GB")}.
          </p>
          {preview.sample.length > 0 && (
            <ul className="mt-2 space-y-1.5">
              {preview.sample.map((x, i) => (
                <li key={i} className="break-words"><span className="font-medium">{x.name ?? "Name not given"}</span><span className="block text-xs text-ink-muted">{x.institution ?? ""}</span><span className="block text-xs text-ink-muted">{x.paper}</span></li>
              ))}
            </ul>
          )}
          {preview.new > 0 && (
            <label className="mt-3 flex items-start gap-2"><input type="checkbox" name="confirm" className="mt-0.5 h-4 w-4" />I checked that this country&rsquo;s rule allows emailing these authors without consent.</label>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" name="mode" value="preview" disabled={pending} className={preview?.new ? secondaryCls : buttonCls}>{pending ? "Searching…" : "Preview"}</button>
        {preview && preview.new > 0 && <button type="submit" name="mode" value="import" disabled={pending} className={buttonCls}>Import {preview.new.toLocaleString("en-GB")}</button>}
        {state && <p role={state.ok ? "status" : "alert"} className={`text-sm ${state.ok ? "text-success-ink" : "text-danger-ink"}`}>{state.ok ? state.message : state.error}</p>}
      </div>
    </form>
  );
}
