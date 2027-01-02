"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, Copy, FilePlus2 } from "lucide-react";
import { AiButton, AiError, AiLabel } from "@/components/ai";
import { hasSession } from "@/lib/supabase/has-session";
import { addJustificationToProtocol, explainResultWithAi } from "@/app/tools/ai-actions";
import type { ExplainKind, ExplainResult } from "@/lib/tools/ai/explain";

// After a calculator result: AI explains it in plain words, or, for a sample size, writes the justification paragraph for a protocol.
// The server computes the result again from these inputs and writes only from that; numbers it cannot find there are shown as a warning,
// and such a paragraph cannot be added to a protocol. Signed-out visitors sign in over the page, and the request carries on.


type Props = {
  slug: string;
  /** The inputs the shown result was calculated from. */
  values: Record<string, string>;
  justify: boolean;
  studies: { id: string; title: string }[];
  /** Opens the sign-in panel; `then` runs once signed in here. */
  onNeedSignIn?: (kind: ExplainKind, then: () => void) => void;
  /** Run this once on arrival: the person came back from signing in elsewhere after asking for it. */
  autoRun?: ExplainKind | null;
  onAutoRun?: () => void;
};

export function AiResultHelp({ slug, values, justify, studies, onNeedSignIn, autoRun = null, onAutoRun }: Props) {
  const [busy, setBusy] = useState<ExplainKind | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [signIn, setSignIn] = useState(false);
  const [out, setOut] = useState<{ kind: ExplainKind; r: ExplainResult } | null>(null);
  const [copied, setCopied] = useState(false);
  const [studyId, setStudyId] = useState(studies[0]?.id ?? "");
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState<{ ok: boolean; text: string; href?: string } | null>(null);
  const project = studyId || studies[0]?.id || "";

  const lastKind = useRef<ExplainKind>("explain");
  async function run(kind: ExplainKind) {
    lastKind.current = kind;
    setError(null); setAdded(null); setBusy(kind);
    try {
      const gate = () => { setSignIn(true); onNeedSignIn?.(kind, () => { setSignIn(false); void run(kind); }); };
      if (!(await hasSession())) { gate(); return; }
      const r = await explainResultWithAi(slug, values, kind, crypto.randomUUID());
      if (r.ok) { setSignIn(false); setOut({ kind, r: r.result }); }
      else if (r.signIn) gate();
      else setError(r.error);
    } catch {
      setError("Could not reach the server. Try again.");
    } finally {
      setBusy(null);
    }
  }

  const started = useRef(false);
  useEffect(() => {
    if (!autoRun || started.current) return;
    started.current = true;
    onAutoRun?.();
    void run(autoRun);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRun]);

  async function copy() {
    if (!out) return;
    const refs = out.r.references.length ? `\n\nFormula source: ${out.r.references.join("; ")}` : "";
    try { await navigator.clipboard.writeText(out.r.text + refs); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* clipboard unavailable */ }
  }

  async function add() {
    if (!out || !project) return;
    setAdding(true); setAdded(null);
    try {
      const r = await addJustificationToProtocol(project, slug, values, out.r.text, out.r.references);
      setAdded(r.error ? { ok: false, text: r.error } : { ok: true, text: r.message ?? "Added.", href: r.href });
    } catch {
      setAdded({ ok: false, text: "Could not reach the server. Try again." });
    } finally {
      setAdding(false);
    }
  }

  return (
    <div className="mt-5 rounded-lg border border-line p-4 print:hidden">
      <div className="flex flex-wrap gap-2">
        <AiButton label="Explain in plain words" busyLabel="Explaining..." busy={busy === "explain"} disabled={!!busy} onClick={() => run("explain")} />
        {justify && <AiButton label="Write sample size paragraph" busyLabel="Writing..." busy={busy === "justify"} disabled={!!busy} onClick={() => run("justify")} />}
      </div>
      {signIn && (
        <p className="mt-2 text-sm text-navy">
          <button type="button" onClick={() => onNeedSignIn?.(lastKind.current, () => { setSignIn(false); void run(lastKind.current); })} className="font-medium text-cobalt underline">Sign in or create a free account</button> to use AI on your result. Your inputs stay in this browser.
        </p>
      )}
      <AiError message={error} className="mt-3" />
      {out && (
        <div className="mt-4 border-t border-line pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-navy">{out.kind === "justify" ? "Sample size justification" : "What this result means"}</h3>
            <AiLabel note="AI wrote this from the calculator's inputs and result, computed again on the server. Every number in it was checked against that result. Check the wording before you use it." />
          </div>
          <div className="mt-2 space-y-2 text-sm text-navy/85">{out.r.text.split(/\n{2,}/).map((p, i) => <p key={i}>{p}</p>)}</div>
          {out.r.references.length > 0 && <p className="mt-2 text-xs text-navy/70">Formula source: {out.r.references.join("; ")}</p>}
          {out.r.untraced.length > 0 && (
            <p role="alert" className="mt-2 rounded-md bg-amber-50 p-2 text-xs text-amber-900">These numbers are not in the calculator&apos;s result: {out.r.untraced.join(", ")}. Correct them before you use this text.</p>
          )}
          {out.r.namesSource && (
            <p role="alert" className="mt-2 rounded-md bg-amber-50 p-2 text-xs text-amber-900">This text names a source that is not in the calculator&apos;s references. Check it or remove it.</p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button type="button" onClick={copy} className="inline-flex items-center gap-1.5 rounded-md border border-navy/25 px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt">
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} {copied ? "Copied" : "Copy text"}
            </button>
            {out.kind === "justify" && studies.length > 0 && out.r.untraced.length === 0 && !out.r.namesSource && (
              <>
                {studies.length > 1 && (
                  <>
                    <label htmlFor="ai-study-pick" className="sr-only">Project</label>
                    <select id="ai-study-pick" value={project} onChange={(e) => setStudyId(e.target.value)} className="min-w-0 max-w-full rounded-md border border-navy/25 bg-white px-2 py-1.5 text-xs text-navy">
                      {studies.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
                    </select>
                  </>
                )}
                <button type="button" disabled={adding} onClick={add} className="inline-flex items-center gap-1.5 rounded-md bg-cobalt px-3 py-1.5 text-xs font-medium text-white hover:bg-cobalt-dark disabled:opacity-50">
                  <FilePlus2 className="h-3.5 w-3.5" /> Add to my protocol
                </button>
              </>
            )}
          </div>
          {added && (
            <p role="status" className={`mt-2 text-sm ${added.ok ? "text-teal-ink" : "text-red-700"}`}>
              {added.text}{added.href && <> <Link href={added.href} className="font-medium underline">Open the protocol</Link></>}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
