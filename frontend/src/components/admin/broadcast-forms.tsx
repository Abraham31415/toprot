"use client";

import { useActionState, useMemo, useState } from "react";
import { cancelAction, deleteDraftAction, saveDraftAction, sendMoreAction, startAction, testAction } from "@/app/admin/email/actions";
import type { ActionResult } from "@/lib/admin/auth";
import { Field, buttonCls, dangerButtonCls, inputCls } from "./ui";

// Forms for group email. The server re-checks everything; these only collect the choices and show the server's answer.

function Result({ state }: { state: ActionResult | undefined }) {
  if (!state) return null;
  return <p role={state.ok ? "status" : "alert"} className={`text-sm ${state.ok ? "text-success-ink" : "text-danger-ink"}`}>{state.ok ? state.message : state.error}</p>;
}

const secondaryCls = "h-9 rounded-control border border-line-strong bg-surface px-3 text-sm font-medium text-ink hover:border-primary disabled:opacity-60";

export type Person = { id: string; email: string; name: string | null; plan: string; suspended: boolean; unconfirmed: boolean; no_news: boolean };
export type Draft = { id: string; subject: string; body: string; kind: "news" | "service"; audience: { type: "all" } | { type: "plan"; plan: string } | { type: "users"; users: string[] } };

function PeoplePicker({ people, initial }: { people: Person[]; initial: string[] }) {
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(initial));
  const [q, setQ] = useState("");
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? people.filter((p) => p.email.includes(t) || (p.name ?? "").toLowerCase().includes(t) || p.plan === t) : people;
  }, [people, q]);
  const toggle = (id: string, on: boolean) => setChosen((c) => { const n = new Set(c); if (on) n.add(id); else n.delete(id); return n; });
  return (
    <div className="rounded-card border border-line bg-surface p-3">
      {[...chosen].map((id) => <input key={id} type="hidden" name="user" value={id} />)}
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="people-q" className="sr-only">Search people</label>
        <input id="people-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, email or plan" className={`${inputCls} max-w-xs`} />
        <button type="button" className={secondaryCls} onClick={() => setChosen((c) => new Set([...c, ...shown.map((p) => p.id)]))}>Tick all shown ({shown.length.toLocaleString("en-GB")})</button>
        <button type="button" className={secondaryCls} onClick={() => setChosen(new Set())}>Clear</button>
        <span className="text-sm text-ink-soft" aria-live="polite">{chosen.size.toLocaleString("en-GB")} ticked</span>
      </div>
      <ul className="mt-3 max-h-80 divide-y divide-line overflow-y-auto rounded-control border border-line" aria-label="People">
        {shown.slice(0, 500).map((p) => (
          <li key={p.id}>
            <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-hover">
              <input type="checkbox" className="h-4 w-4" checked={chosen.has(p.id)} onChange={(e) => toggle(p.id, e.target.checked)} />
              <span className="min-w-0 flex-1"><span className="font-medium text-ink">{p.name ?? p.email}</span>{p.name && <span className="block truncate text-xs text-ink-muted">{p.email}</span>}</span>
              <span className="text-xs text-ink-muted">{p.plan}{p.suspended ? " · suspended" : ""}{p.unconfirmed ? " · unconfirmed" : ""}{p.no_news ? " · no news" : ""}</span>
            </label>
          </li>
        ))}
        {shown.length === 0 && <li className="px-3 py-2 text-sm text-ink-muted">Nobody matches.</li>}
        {shown.length > 500 && <li className="px-3 py-2 text-xs text-ink-muted">Showing the first 500 of {shown.length.toLocaleString("en-GB")}. Search to narrow the list; &ldquo;Tick all shown&rdquo; ticks all {shown.length.toLocaleString("en-GB")}.</li>}
      </ul>
    </div>
  );
}

export function ComposeBroadcastForm({ people, draft, initialPlan, initialUsers }: { people: Person[]; draft: Draft | null; initialPlan: string | null; initialUsers: string[] }) {
  const [state, action, pending] = useActionState(saveDraftAction, undefined);
  const start = draft?.audience.type ?? (initialUsers.length ? "users" : initialPlan ? "plan" : "all");
  const [audience, setAudience] = useState<string>(start);
  const plan = draft?.audience.type === "plan" ? draft.audience.plan : initialPlan ?? "pro";
  const users = draft?.audience.type === "users" ? draft.audience.users : initialUsers;
  return (
    <form action={action} className="space-y-5">
      {draft && <input type="hidden" name="id" value={draft.id} />}
      <fieldset>
        <legend className="type-label">Who gets it</legend>
        <div className="mt-2 space-y-2 text-sm">
          <label className="flex items-center gap-2"><input type="radio" name="audience" value="all" checked={audience === "all"} onChange={() => setAudience("all")} />Everyone with an account</label>
          <label className="flex flex-wrap items-center gap-2"><input type="radio" name="audience" value="plan" checked={audience === "plan"} onChange={() => setAudience("plan")} />Everyone on a plan
            <select name="plan" defaultValue={plan} disabled={audience !== "plan"} aria-label="Plan" className={`${inputCls} w-auto`}>
              <option value="free">Free</option><option value="pro">Pro</option><option value="team">Team</option>
            </select>
          </label>
          <label className="flex items-center gap-2"><input type="radio" name="audience" value="users" checked={audience === "users"} onChange={() => setAudience("users")} />People I choose</label>
        </div>
        {audience === "users" && <div className="mt-3"><PeoplePicker people={people} initial={users} /></div>}
        <p className="type-caption mt-2">Suspended accounts and addresses that were never confirmed are always left out. The next page shows exactly who gets it before anything is sent.</p>
      </fieldset>
      <fieldset>
        <legend className="type-label">What kind of email</legend>
        <div className="mt-2 space-y-2 text-sm">
          <label className="flex items-start gap-2"><input type="radio" name="kind" value="news" defaultChecked={(draft?.kind ?? "news") === "news"} className="mt-1" /><span><span className="font-medium">Product news</span><span className="block text-ink-soft">New features, tips, announcements. People who turned off product news are left out, and each email has an unsubscribe link.</span></span></label>
          <label className="flex items-start gap-2"><input type="radio" name="kind" value="service" defaultChecked={draft?.kind === "service"} className="mt-1" /><span><span className="font-medium">Service notice</span><span className="block text-ink-soft">Only for things people need to know about their account or the service (changes to terms or prices, planned downtime, security). Goes to everyone in the audience, with no unsubscribe link.</span></span></label>
        </div>
      </fieldset>
      <Field label="Subject"><input name="subject" required maxLength={200} defaultValue={draft?.subject} className={inputCls} /></Field>
      <Field label="Message" hint="Plain text. {first_name} becomes each person's first name (or &quot;there&quot;).">
        <textarea name="body" required maxLength={20000} rows={14} defaultValue={draft?.body ?? "Hi {first_name},\n\n"} className={`${inputCls} h-auto py-2`} />
      </Field>
      <button type="submit" disabled={pending} className={buttonCls}>{pending ? "Saving..." : "Save and review"}</button>
      <Result state={state} />
    </form>
  );
}

export function TestButton({ id, to }: { id: string; to: string }) {
  const [state, action, pending] = useActionState(testAction, undefined);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="id" value={id} />
      <button type="submit" disabled={pending} className={secondaryCls}>{pending ? "Sending test..." : `Send a test to ${to}`}</button>
      <Result state={state} />
    </form>
  );
}

export function StartForm({ id, count }: { id: string; count: number }) {
  const [state, action, pending] = useActionState(startAction, undefined);
  const who = `${count.toLocaleString("en-GB")} ${count === 1 ? "person" : "people"}`;
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="expected" value={count} />
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="confirm" value="yes" required className="mt-0.5 h-4 w-4" /><span>I have checked the message and want to send it to {who}. This cannot be undone.</span></label>
      <button type="submit" disabled={pending} className={buttonCls}>{pending ? "Sending..." : `Send to ${who}`}</button>
      <Result state={state} />
    </form>
  );
}

export function SendMoreButton({ id }: { id: string }) {
  const [state, action, pending] = useActionState(sendMoreAction, undefined);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="id" value={id} />
      <button type="submit" disabled={pending} className={secondaryCls}>{pending ? "Sending..." : "Send more now"}</button>
      <Result state={state} />
    </form>
  );
}

export function CancelButton({ id }: { id: string }) {
  const [state, action, pending] = useActionState(cancelAction, undefined);
  return (
    <form action={action} className="space-y-2" onSubmit={(e) => { if (!window.confirm("Stop sending? People still waiting will not get this email.")) e.preventDefault(); }}>
      <input type="hidden" name="id" value={id} />
      <button type="submit" disabled={pending} className={dangerButtonCls}>{pending ? "Stopping..." : "Stop sending"}</button>
      <Result state={state} />
    </form>
  );
}

export function DeleteDraftButton({ id }: { id: string }) {
  const [state, action, pending] = useActionState(deleteDraftAction, undefined);
  return (
    <form action={action} className="space-y-2" onSubmit={(e) => { if (!window.confirm("Delete this draft?")) e.preventDefault(); }}>
      <input type="hidden" name="id" value={id} />
      <button type="submit" disabled={pending} className={dangerButtonCls}>{pending ? "Deleting..." : "Delete draft"}</button>
      <Result state={state} />
    </form>
  );
}
