"use client";

import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { AiButton, AiError, AiLabel } from "@/components/ai";
import { Hint } from "@/components/ds/hint";
import { pickToolWithAi } from "@/app/tools/ai-actions";
import { browserStorage, defaultValues, writeDraft } from "@/lib/tools/draft";
import { prefillKey } from "@/lib/tools/ai/prefill";
import type { ToolPick } from "@/lib/tools/ai/pick";

// "Which tool do I need" under the Research Toolkit search. Shown when the search reads like a study question. Signed-out visitors see a
// one-line invitation to sign in; signed-in people get one suggested calculator with the inputs their description stated, which open
// in the calculator for them to check. The calculator computes; AI only chooses and fills.

/** Whether someone is signed in. The sign-in code loads only when asked, so the directory stays light for everyone else. */
async function hasSession(): Promise<boolean> {
  try {
    const { createClient } = await import("@/lib/supabase/client");
    const { data } = await createClient().auth.getSession();
    return !!data.session;
  } catch {
    return false;
  }
}

/** Puts the picked inputs into the calculator's saved draft and leaves a note for its page, then opens it. */
async function openPick(p: Extract<ToolPick, { kind: "tool" }>) {
  // The calculator list loads only now, so the directory page stays light.
  const { getCalculator } = await import("@/lib/tools/registry");
  const calc = getCalculator(p.slug);
  if (calc) {
    writeDraft(browserStorage(), calc.slug, calc.fields, { ...defaultValues(calc.fields), ...p.inputs });
    try { window.sessionStorage.setItem(prefillKey(calc.slug), JSON.stringify({ reason: p.reason, filled: p.filled, missing: p.missing })); } catch { /* storage unavailable */ }
  }
  window.location.assign(p.href);
}

export function AiToolFinder({ query }: { query: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signIn, setSignIn] = useState(false);
  const [pick, setPick] = useState<{ q: string; p: ToolPick } | null>(null);
  const q = query.replace(/\s+/g, " ").trim();
  const shown = pick && pick.q === q ? pick.p : null;

  async function ask() {
    setError(null);
    setBusy(true);
    try {
      if (!(await hasSession())) { setSignIn(true); return; }
      const r = await pickToolWithAi(q, crypto.randomUUID());
      if (r.ok) setPick({ q, p: r.pick });
      else if (r.signIn) setSignIn(true);
      else setError(r.error);
    } catch {
      setError("Could not reach the server. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const next = encodeURIComponent(`/tools?q=${encodeURIComponent(q)}`);
  return (
    <div className="mt-2 px-1" aria-live="polite">
      {!shown && !signIn && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <AiButton label="Ask AI which tool fits" busyLabel="Finding the tool..." busy={busy} onClick={ask} />
          <Hint label="How it works" compact>
            <p>AI reads your description, picks one calculator and fills only the values you wrote. You check them and press Calculate; the calculator works out every number.</p>
            <p>Needs a free account and uses a few AI credits.</p>
          </Hint>
        </div>
      )}
      {signIn && !shown && (
        <p className="text-sm text-navy">
          <a href={`/login?next=${next}`} className="font-medium text-cobalt underline">Sign in</a> or{" "}
          <a href={`/register?next=${next}`} className="font-medium text-cobalt underline">create a free account</a> to let AI pick the tool for you.
        </p>
      )}
      <AiError message={error} className="mt-2" />
      {shown && (
        <section aria-label="AI suggestion" className="mt-1 rounded-xl border border-cobalt/30 bg-surface p-4">
          {shown.kind === "none" ? (
            <p className="text-sm text-navy">{shown.reason}</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm text-navy">Suggested: <span className="font-semibold">{shown.name}</span></p>
                <AiLabel note="AI chose this calculator and filled only the values your description states. Check the inputs before you calculate; the calculator works out the result." />
              </div>
              <p className="mt-1 text-sm text-navy/80">{shown.reason}</p>
              {shown.filled.length > 0 && (
                <p className="mt-2 text-xs text-navy/75">Filled from your description: {shown.filled.map((f) => `${f.label} ${f.value}`).join("; ")}</p>
              )}
              {shown.missing.length > 0 && <p className="mt-1 text-xs text-navy/75">Still to decide: {shown.missing.join("; ")}</p>}
              <button type="button" onClick={() => void openPick(shown)} className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-cobalt px-3 py-1.5 text-sm font-medium text-white hover:bg-cobalt-dark">
                Open {shown.filled.length ? "with these inputs" : "the calculator"} <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </>
          )}
        </section>
      )}
    </div>
  );
}
