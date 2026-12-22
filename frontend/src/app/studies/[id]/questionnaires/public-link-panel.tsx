"use client";

import { useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Link2 } from "lucide-react";
import { setPublicLink } from "./form-actions";

/** The public link of an open form (PR 22): consent text, optional cap and closing date, on or off, and the link to copy. */
export function PublicLinkPanel({ studyId, formId, token, on, consent, maxResponses, closesOn, defaultConsentText }: {
  studyId: string; formId: string; token: string | null; on: boolean; consent: string; maxResponses: number | null; closesOn: string | null; defaultConsentText: string;
}) {
  const router = useRouter();
  const [text, setText] = useState(consent || defaultConsentText);
  const [cap, setCap] = useState(maxResponses ? String(maxResponses) : "");
  const [closes, setCloses] = useState(closesOn ?? "");
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();
  // The site's own address, read in the browser so a preview deployment gives its own link (empty while rendering on the server).
  const origin = useSyncExternalStore(() => () => {}, () => window.location.origin, () => "");
  const link = token && on && origin ? `${origin}/f/${token}` : null;
  const save = (next: boolean) => start(async () => {
    setError(null);
    const r = await setPublicLink(studyId, formId, { on: next, consent: text, maxResponses: cap, closesOn: closes });
    if (r.error) setError(r.error); else router.refresh();
  });
  const copy = async () => {
    if (!link) return;
    try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* clipboard unavailable */ }
  };
  return (
    <details className="w-full rounded-md border border-line bg-surface-soft/50 p-2 text-xs text-navy" open={on}>
      <summary className="flex cursor-pointer list-none items-center gap-1 font-medium"><Link2 className="h-3.5 w-3.5" aria-hidden="true" />Public link {on ? "(on)" : "(off)"}</summary>
      <div className="mt-2 flex flex-col gap-2">
        <p className="text-navy/65">Anyone with the link can answer without an account, after agreeing on a consent screen. Use it for self-completed surveys.</p>
        {link && (
          <div className="flex gap-2">
            <input readOnly value={link} aria-label="Public link" className="min-w-0 flex-1 rounded-md border border-navy/25 bg-white px-2 py-1.5 font-mono text-[11px]" onFocus={(e) => e.currentTarget.select()} />
            <button type="button" onClick={copy} className="rounded-md border border-navy/25 px-2 py-1.5 font-medium">{copied ? "Copied" : "Copy"}</button>
          </div>
        )}
        <label className="flex flex-col gap-1 font-medium text-navy/80">
          Consent screen
          <textarea value={text} rows={5} maxLength={4000} onChange={(e) => setText(e.target.value)} className="rounded-md border border-navy/25 bg-white px-2 py-1.5 text-sm font-normal text-navy" />
        </label>
        <div className="flex flex-wrap gap-3">
          <label className="flex flex-col gap-1 font-medium text-navy/80">
            Stop after (responses, optional)
            <input inputMode="numeric" value={cap} onChange={(e) => setCap(e.target.value)} className="w-32 rounded-md border border-navy/25 bg-white px-2 py-1.5 text-sm font-normal text-navy" />
          </label>
          <label className="flex flex-col gap-1 font-medium text-navy/80">
            Close on (optional)
            <input type="date" value={closes} onChange={(e) => setCloses(e.target.value)} className="rounded-md border border-navy/25 bg-white px-2 py-1.5 text-sm font-normal text-navy" />
          </label>
        </div>
        {error && <p role="alert" className="text-red-600">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={pending} onClick={() => save(true)} className="rounded-md bg-cobalt px-3 py-1.5 font-medium text-white disabled:opacity-50">{on ? "Save changes" : "Turn on public link"}</button>
          {on && <button type="button" disabled={pending} onClick={() => save(false)} className="rounded-md border border-navy/25 px-3 py-1.5 font-medium disabled:opacity-50">Turn off</button>}
        </div>
      </div>
    </details>
  );
}
