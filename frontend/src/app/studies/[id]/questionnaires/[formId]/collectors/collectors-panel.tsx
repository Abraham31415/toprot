"use client";

import { useState, useTransition } from "react";
import { progressText, type FormCollector, type Mismatch } from "@/lib/data-collection/collectors";
import { assignCollector, inviteCollector, removeCollector, resolveCheck, setDoubleEntry } from "./actions";

const btn = "rounded-md border border-navy/25 px-3 py-1.5 text-xs font-medium text-navy disabled:opacity-50";

export function InviteCollector({ studyId, formId }: { studyId: string; formId: string }) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [msg, setMsg] = useState<{ text: string; link?: string | null; bad?: boolean } | null>(null);
  const [pending, start] = useTransition();
  const send = () => start(async () => {
    const r = await inviteCollector(studyId, formId, email, name);
    if (r.error) { setMsg({ text: r.error, bad: true }); return; }
    setEmail(""); setName("");
    setMsg(r.link === null ? { text: "Already a collector. They are now assigned to this form." }
      : { text: r.emailed ? "Invitation emailed. You can also share this link:" : "The email could not be sent. Share this link with them:", link: r.link });
  });
  return (
    <div className="mt-2 rounded-lg border border-line bg-white p-3">
      <div className="flex flex-col gap-2 sm:flex-row">
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" aria-label="Collector's email" className="min-w-0 flex-1 rounded-md border border-navy/25 px-3 py-2 text-sm" />
        <input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="Name (optional)" aria-label="Collector's name" className="min-w-0 flex-1 rounded-md border border-navy/25 px-3 py-2 text-sm" />
        <button type="button" onClick={send} disabled={pending || !email.trim()} className="rounded-md bg-cobalt px-4 py-2 text-sm font-medium text-white disabled:opacity-50">{pending ? "Inviting..." : "Invite"}</button>
      </div>
      {msg && (
        <div role={msg.bad ? "alert" : "status"} className={`mt-2 text-xs ${msg.bad ? "text-red-700" : "text-navy/80"}`}>
          <p>{msg.text}</p>
          {msg.link && <input readOnly value={msg.link} onFocus={(e) => e.currentTarget.select()} aria-label="Invitation link" className="mt-1 w-full rounded-md border border-navy/20 bg-paper px-2 py-1 font-mono text-[11px]" />}
        </div>
      )}
    </div>
  );
}

export function CollectorList({ studyId, formId, collectors, canAssign }: { studyId: string; formId: string; collectors: FormCollector[]; canAssign: boolean }) {
  if (collectors.length === 0) return <p className="mt-3 text-sm text-navy/60">No collectors yet.</p>;
  return <ul className="mt-3 space-y-2">{collectors.map((c) => <CollectorRow key={c.id} studyId={studyId} formId={formId} c={c} canAssign={canAssign} />)}</ul>;
}

function CollectorRow({ studyId, formId, c, canAssign }: { studyId: string; formId: string; c: FormCollector; canAssign: boolean }) {
  const [target, setTarget] = useState(c.target ? String(c.target) : "");
  const [err, setErr] = useState("");
  const [pending, start] = useTransition();
  const run = (f: () => Promise<{ error?: string }>) => start(async () => { const r = await f(); setErr(r.error ?? ""); });
  return (
    <li className="rounded-lg border border-line bg-white p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 text-sm text-navy">
          <span className="block truncate font-medium">{c.name || c.email}</span>
          <span className="block truncate text-xs text-navy/60">{c.name ? `${c.email} · ` : ""}{c.status === "invited" ? "Invited, not joined yet" : c.assigned ? progressText(c.entered, c.target) : "Not assigned to this form"}</span>
        </span>
        <span className="flex flex-wrap items-center gap-2">
          {c.assigned ? (
            <>
              <label className="flex items-center gap-1 text-xs text-navy/70">Target
                <input inputMode="numeric" value={target} onChange={(e) => setTarget(e.target.value)} onBlur={() => target !== (c.target ? String(c.target) : "") && run(() => assignCollector(studyId, formId, c.id, true, target))}
                  disabled={!canAssign || pending} className="w-20 rounded-md border border-navy/25 px-2 py-1 text-xs" aria-label={`Target for ${c.name || c.email}`} />
              </label>
              <button type="button" className={btn} disabled={pending} onClick={() => run(() => assignCollector(studyId, formId, c.id, false, ""))}>Unassign</button>
            </>
          ) : (
            <button type="button" className={btn} disabled={pending || !canAssign} onClick={() => run(() => assignCollector(studyId, formId, c.id, true, ""))}>Assign</button>
          )}
          <button type="button" className={`${btn} text-red-700`} disabled={pending} onClick={() => confirm(`Remove ${c.name || c.email} as a collector? The records they entered stay.`) && run(() => removeCollector(studyId, formId, c.id))}>Remove</button>
        </span>
      </div>
      {err && <p role="alert" className="mt-1 text-xs text-red-700">{err}</p>}
    </li>
  );
}

export function DoubleEntrySwitch({ studyId, formId, on, disabled }: { studyId: string; formId: string; on: boolean; disabled: boolean }) {
  const [err, setErr] = useState("");
  const [pending, start] = useTransition();
  return (
    <div className="mt-2">
      <label className="flex items-center gap-2 text-sm text-navy">
        <input type="checkbox" checked={on} disabled={disabled || pending} onChange={(e) => start(async () => { const r = await setDoubleEntry(studyId, formId, e.target.checked); setErr(r.error ?? ""); })} />
        Enter every record twice and cross-check
      </label>
      {err && <p role="alert" className="mt-1 text-xs text-red-700">{err}</p>}
    </div>
  );
}

export function MismatchList({ studyId, formId, mismatches }: { studyId: string; formId: string; mismatches: Mismatch[] }) {
  if (mismatches.length === 0) return <p className="mt-3 text-sm text-navy/60">No differences to check.</p>;
  return <ul className="mt-3 space-y-3">{mismatches.map((m) => <MismatchRow key={m.response_id} studyId={studyId} formId={formId} m={m} />)}</ul>;
}

function MismatchRow({ studyId, formId, m }: { studyId: string; formId: string; m: Mismatch }) {
  const [picks, setPicks] = useState<Record<string, string>>({});
  const [err, setErr] = useState("");
  const [pending, start] = useTransition();
  const keys = Object.keys(m.differences);
  const show = (v: string | null) => (v === null || v === "" ? "(blank)" : v);
  return (
    <li className="rounded-lg border border-amber-200 bg-white p-3">
      <p className="text-sm font-medium text-navy">Record {m.record_number}</p>
      <p className="text-xs text-navy/60">First entry: {m.first_by || "unknown"} · Second entry: {m.second_by || "unknown"}</p>
      <div className="mt-2 space-y-2">
        {keys.map((k) => {
          const d = m.differences[k];
          const options = Array.from(new Set([d.first ?? "", d.second ?? ""]));
          return (
            <fieldset key={k} className="text-xs text-navy">
              <legend className="font-mono text-navy/80">{k}</legend>
              <div className="mt-1 flex flex-wrap gap-3">
                {options.map((v, i) => (
                  <label key={i} className="flex items-center gap-1">
                    <input type="radio" name={`${m.response_id}-${k}`} checked={picks[k] === v} onChange={() => setPicks((p) => ({ ...p, [k]: v }))} />
                    {show(v)} <span className="text-navy/50">({v === (d.first ?? "") && v === (d.second ?? "") ? "both" : v === (d.first ?? "") ? "first" : "second"})</span>
                  </label>
                ))}
              </div>
            </fieldset>
          );
        })}
      </div>
      {err && <p role="alert" className="mt-2 text-xs text-red-700">{err}</p>}
      <button type="button" disabled={pending || keys.some((k) => picks[k] === undefined)} onClick={() => start(async () => { const r = await resolveCheck(studyId, formId, m.response_id, m.differences, picks); setErr(r.error ?? ""); })}
        className="mt-3 rounded-md bg-cobalt px-4 py-1.5 text-xs font-medium text-white disabled:opacity-50">{pending ? "Saving..." : "Keep these values"}</button>
    </li>
  );
}
