"use client";

import { useActionState, useState, useTransition } from "react";
import { domainChecksAction, mailboxChecksAction, openAlexConfirmAction, openAlexLookupAction, openAlexNoneAction, orcidMatchAction, type LookupResult } from "@/app/admin/leads/checks/actions";
import type { ActionResult } from "@/lib/admin/auth";
import { Badge, buttonCls } from "./ui";

// Forms for address checks and OpenAlex. The server decides which leads are checked and re-checks everything.

function Result({ state }: { state: ActionResult | undefined }) {
  if (!state) return null;
  return <p role={state.ok ? "status" : "alert"} className={`text-sm ${state.ok ? "text-success-ink" : "text-danger-ink"}`}>{state.ok ? state.message : state.error}</p>;
}
const secondaryCls = "h-9 rounded-control border border-line-strong bg-surface px-3 text-sm font-medium text-ink hover:border-primary disabled:opacity-60";

export function DomainCheckForm({ waiting }: { waiting: number }) {
  const [state, action, pending] = useActionState(domainChecksAction, undefined);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <button type="submit" disabled={pending || waiting === 0} className={buttonCls}>{pending ? "Checking…" : `Check ${Math.min(waiting, 200).toLocaleString("en-GB")} domains`}</button>
      <Result state={state} />
    </form>
  );
}

export function MailboxCheckForm({ waiting, perRun, left, credits }: { waiting: number; perRun: number; left: number; credits: number | null }) {
  const [state, action, pending] = useActionState(mailboxChecksAction, undefined);
  const now = Math.max(0, Math.min(waiting, perRun, left));
  return (
    <form action={action} className="space-y-2">
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="spend" required className="mt-0.5 h-4 w-4" />
        Use up to {now.toLocaleString("en-GB")} ZeroBounce credits, one per address{credits !== null ? ` (${credits.toLocaleString("en-GB")} left on the account)` : ""}.</label>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending || now === 0} className={buttonCls}>{pending ? "Checking…" : `Check ${now.toLocaleString("en-GB")} mailboxes`}</button>
        <Result state={state} />
      </div>
    </form>
  );
}

export function OrcidMatchForm({ waiting }: { waiting: number }) {
  const [state, action, pending] = useActionState(orcidMatchAction, undefined);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <button type="submit" disabled={pending || waiting === 0} className={secondaryCls}>{pending ? "Matching…" : `Match ${Math.min(waiting, 25).toLocaleString("en-GB")} by ORCID`}</button>
      <Result state={state} />
    </form>
  );
}

function ConfirmForm({ leadId, authorId }: { leadId: string; authorId: string }) {
  const [state, action, pending] = useActionState(openAlexConfirmAction, undefined);
  return (
    <form action={action} className="mt-2 space-y-2">
      <input type="hidden" name="lead" value={leadId} /><input type="hidden" name="author" value={authorId} />
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="same" required className="mt-0.5 h-4 w-4" />This is the same person.</label>
      <div className="flex flex-wrap items-center gap-3"><button type="submit" disabled={pending} className={secondaryCls}>Use this record</button><Result state={state} /></div>
    </form>
  );
}

export function OpenAlexPanel({ leadId }: { leadId: string }) {
  const [result, setResult] = useState<LookupResult | null>(null);
  const [busy, start] = useTransition();
  const [none, noneAction, nonePending] = useActionState(openAlexNoneAction, undefined);
  const list = result?.ok ? (result.orcid ? [result.orcid] : result.candidates) : [];
  return (
    <div className="space-y-3">
      <button type="button" disabled={busy} className={secondaryCls} onClick={() => start(async () => setResult(await openAlexLookupAction(leadId)))}>{busy ? "Searching…" : "Find in OpenAlex"}</button>
      {result && !result.ok && <p role="alert" className="text-sm text-danger-ink">{result.error}</p>}
      {result?.ok && list.length === 0 && <p className="text-sm text-ink-muted">OpenAlex has no record under this name.</p>}
      {result?.ok && result.orcid && <p className="text-sm text-ink-soft">This record has the lead&rsquo;s ORCID.</p>}
      {list.length > 0 && (
        <ul className="divide-y divide-line rounded-card border border-line bg-surface">
          {list.map((a) => (
            <li key={a.id} className="px-3 py-2 text-sm">
              <p className="font-medium">{a.name} <span className="font-normal text-ink-muted">· {a.works.toLocaleString("en-GB")} works</span>{" "}
                {a.fit === "match" ? <Badge tone="success">Institution matches</Badge> : a.fit === "country" ? <Badge tone="info">Same country</Badge> : <Badge>Different institution</Badge>}</p>
              <p className="text-xs text-ink-muted">{a.institutions.map((i) => `${i.name}${i.country ? ` (${i.country})` : ""}`).join("; ") || "No institution listed"}</p>
              <a href={`https://openalex.org/${a.id}`} target="_blank" rel="noopener noreferrer nofollow" className="text-xs text-primary hover:underline">Open the record</a>
              <ConfirmForm leadId={leadId} authorId={a.id} />
            </li>
          ))}
        </ul>
      )}
      {result?.ok && (
        <form action={noneAction} className="flex flex-wrap items-center gap-3">
          <input type="hidden" name="lead" value={leadId} />
          <button type="submit" disabled={nonePending} className="text-sm font-medium text-ink-soft hover:underline">{list.length ? "None of these is the person" : "Mark as looked up"}</button>
          {none && <Result state={none} />}
        </form>
      )}
    </div>
  );
}
