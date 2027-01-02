"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { hasSession } from "@/lib/supabase/has-session";
import { saveResume, takeResume } from "@/lib/auth/resume";

// The panel and its sign-in code load only when someone is asked to sign in, so public pages such as the calculators stay light.
const SignInDialog = dynamic(() => import("./sign-in-dialog").then((m) => m.SignInDialog), { ssr: false });

/**
 * Sign in over the page and carry on. `ask(reason, state, then)` opens the panel; once signed in here, `then` runs at once. When the
 * sign-in leaves the page (Google, Microsoft, ORCID, a confirmation email), `state` is kept under `key`, and when the person comes back
 * signed in, `onReturn(state)` runs on this page, so it can put back what they typed and carry on.
 */
export function useSignIn<T>(key: string, onReturn: (state: T) => void): { ask: (reason: string, state: T, then: () => void) => void; dialog: ReactNode } {
  const [open, setOpen] = useState<{ reason: string; state: T; then: () => void } | null>(null);
  const back = useRef(onReturn);
  useEffect(() => { back.current = onReturn; });
  useEffect(() => {
    const kept = takeResume<T>(key);
    if (kept === null) return;
    let live = true;
    void hasSession().then((yes) => { if (live && yes) back.current(kept); }).catch(() => {});
    return () => { live = false; };
  }, [key]);
  const ask = useCallback((reason: string, state: T, then: () => void) => setOpen({ reason, state, then }), []);
  const close = useCallback(() => setOpen(null), []);
  const dialog = open && (
    <SignInDialog reason={open.reason} onClose={close} onLeave={() => saveResume(key, open.state)}
      onSignedIn={() => { const then = open.then; setOpen(null); if (takeResume(key) !== null) then(); }} />
  );
  return { ask, dialog };
}
