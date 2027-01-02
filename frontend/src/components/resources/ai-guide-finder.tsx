"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { AiButton, AiError, AiLabel } from "@/components/ai";
import { Hint } from "@/components/ds/hint";
import { pickGuideWithAi } from "@/app/tools/ai-actions";
import { hasSession } from "@/lib/supabase/has-session";
import { useSignIn } from "@/components/auth/use-sign-in";
import type { GuidePick } from "@/lib/resources/guide-pick";

// "Ask AI which guide fits" under the Resources search, when the search reads like a study question: one guide, and the tool that puts
// it into practice. Signed-out visitors sign in over the page and the pick carries on (components/auth/sign-in-dialog.tsx).

/** The pick's state for a search, so the button can sit in the search box and the answer under it. */
/** `setQuery` puts the search back when the person returns from signing in with Google or Microsoft, because this page's address does not hold it. */
export function useGuidePick(query: string, setQuery?: (q: string) => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signIn, setSignIn] = useState(false);
  const [pick, setPick] = useState<{ q: string; p: GuidePick } | null>(null);
  const q = query.replace(/\s+/g, " ").trim();
  const shown = pick && pick.q === q ? pick.p : null;
  const auth = useSignIn<{ q: string }>("guide-pick", (kept) => { if (kept?.q) { setQuery?.(kept.q); void ask(kept.q); } });

  async function ask(asked: string = q) {
    setError(null);
    setBusy(true);
    try {
      const gate = () => { setSignIn(true); auth.ask("to let AI pick the guide for you", { q: asked }, () => { setSignIn(false); void ask(asked); }); };
      if (!(await hasSession())) { gate(); return; }
      const r = await pickGuideWithAi(asked, crypto.randomUUID());
      if (r.ok) { setSignIn(false); setPick({ q: asked, p: r.pick }); }
      else if (r.signIn) gate();
      else setError(r.error);
    } catch {
      setError("Could not reach the server. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return { q, busy, error, signIn, shown, ask: () => ask(), reopen: () => auth.ask("to let AI pick the guide for you", { q }, () => { setSignIn(false); void ask(q); }), dialog: auth.dialog };
}
export type GuidePickState = ReturnType<typeof useGuidePick>;

/** The sign-in line, the error and AI's suggestion; with `button`, also the "Ask AI which guide fits" button and its hint. */
export function GuidePickPanel({ s, button = true }: { s: GuidePickState; button?: boolean }) {
  const { busy, error, signIn, shown, ask, reopen } = s;
  return (
    <div className="mt-3 text-left" aria-live="polite">
      {button && !shown && !signIn && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1">
          <AiButton label="Ask AI which guide fits" busyLabel="Finding the guide..." busy={busy} onClick={ask} />
          <Hint label="How it works" compact>
            <p>AI reads your description and picks one guide, and the tool that puts it into practice. Needs a free account and uses a few AI credits.</p>
          </Hint>
        </div>
      )}
      {signIn && !shown && (
        <p className="px-1 text-sm text-navy">
          <button type="button" onClick={reopen} className="font-medium text-cobalt underline">Sign in or create a free account</button> to let AI pick the guide for you.
        </p>
      )}
      <AiError message={error} className="mt-2" />
      {shown && (
        <section aria-label="AI suggestion" className="mt-1 rounded-xl border border-cobalt/30 bg-surface p-4">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm text-navy">{shown.guide ? <>Suggested guide: <span className="font-semibold">{shown.guide.title}</span></> : "No guide fits yet."}</p>
            <AiLabel note="AI chose this guide and tool from your description. Read the guide to check it fits your study." />
          </div>
          {shown.reason && <p className="mt-1 text-sm text-navy/80">{shown.reason}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            {shown.guide && (
              <Link href={shown.guide.href} className="inline-flex items-center gap-1.5 rounded-md bg-cobalt px-3 py-1.5 text-sm font-medium text-white hover:bg-cobalt-dark">
                Read the guide <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            )}
            {shown.tool && (
              <Link href={shown.tool.href} className="inline-flex items-center gap-1.5 rounded-md border border-navy/25 px-3 py-1.5 text-sm font-medium text-navy hover:border-cobalt hover:text-cobalt">
                Open {shown.tool.name}
              </Link>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
