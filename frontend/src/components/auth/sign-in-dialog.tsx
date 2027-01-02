"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MailCheck, X } from "lucide-react";
import { GoogleSignInButton } from "@/components/google-signin-button";
import { MicrosoftSignInButton } from "@/components/auth/microsoft-signin-button";
import { OrcidButtonLink } from "@/components/auth/social-button";
import { FormError, OrDivider, PasswordField, SubmitButton, TextField } from "@/components/auth/fields";
import { RoleSwitch, ROLE_LABEL, type Role } from "@/components/auth/role-switch";
import { signInHere, signInOptions, signUpHere } from "@/app/auth/in-place-actions";
import { herePath } from "@/lib/auth/resume";

// Sign in without leaving the page. A page that needs an account for one action (AI on the Research Toolkit, a guide pick, saving a
// result) opens this panel over itself instead of sending the person to /login, so what they typed and the result on screen stay.
//
// With email and password the panel signs in where it is and the action carries on at once. Google, Microsoft and ORCID, and the link in
// a new account's confirmation email, have to leave the page; before they do, the page's state is kept in this browser (lib/auth/resume.ts)
// and the sign-in comes back to the same address, where useSignIn (./use-sign-in.tsx) picks the state up and carries on.

type Mode = "in" | "up" | "sent";

export function SignInDialog({ reason, onClose, onSignedIn, onLeave }: {
  /** What signing in is for, in a few words: "to let AI pick the tool for you". */
  reason: string;
  onClose: () => void;
  /**
   * Signed in here, and the page's account parts have refreshed: carry on. The refresh can build the page afresh (the Research Toolkit
   * opens differently for a signed-in person); then this panel goes with the old page, and the new one carries on from what onLeave kept.
   */
  onSignedIn: () => void;
  /** About to leave the page to sign in elsewhere (Google, Microsoft, ORCID, a confirmation email): keep what is needed to carry on. */
  onLeave: () => void;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("in");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [opts, setOpts] = useState<{ microsoft: boolean; orcid: boolean }>({ microsoft: false, orcid: false });
  const [role, setRole] = useState<Role>("student");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const next = herePath();
  const box = useRef<HTMLDivElement>(null);
  const [signedIn, setSignedIn] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const carried = useRef(false);
  useEffect(() => { if (signedIn && !refreshing && !carried.current) { carried.current = true; onSignedIn(); } }, [signedIn, refreshing, onSignedIn]);

  useEffect(() => { let live = true; void signInOptions().then((o) => { if (live) setOpts(o); }).catch(() => {}); return () => { live = false; }; }, []);
  // Focus goes into the panel, Escape closes it, and the page behind does not scroll.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLElement>("button, input")?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = overflow; before?.focus?.(); };
  }, [onClose]);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null); setPending(true);
    const form = new FormData(e.currentTarget);
    form.set("next", next);
    try {
      if (mode === "in") {
        const r = await signInHere(form);
        if (!r.ok) { setError(r.error); return; }
        // An account with no type yet chooses it first, then comes back here.
        if (r.onboarding) { onLeave(); router.push(`/onboarding?next=${encodeURIComponent(next)}`); return; }
        onLeave();
        setSignedIn(true);
        startRefresh(() => router.refresh());
      } else {
        const r = await signUpHere(form);
        if (!r.ok) { setError(r.error); return; }
        onLeave();
        setMode("sent");
      }
    } catch {
      setError("We could not reach the server. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  const title = signedIn ? "Signed in" : mode === "up" ? "Create a free account" : mode === "sent" ? "Check your email" : "Sign in to continue";
  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-ink/40 sm:items-center sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby="sign-in-title"
        className="flex max-h-[92dvh] w-full flex-col rounded-t-card border border-line bg-surface shadow-raised sm:max-w-md sm:rounded-card">
        <div className="flex items-start gap-2 border-b border-line px-4 py-3">
          <div className="min-w-0 flex-1">
            <h2 id="sign-in-title" className="type-card">{title}</h2>
            {mode !== "sent" && <p className="mt-0.5 text-sm text-ink-soft">A ToProt account is free. Sign in {reason}; you stay on this page.</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-control p-2 text-ink-soft hover:bg-hover"><X className="h-4 w-4" aria-hidden="true" /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
          {signedIn ? (
            <p role="status" className="text-sm text-ink">Signed in. Carrying on where you were…</p>
          ) : mode === "sent" ? (
            <div className="flex gap-3 text-sm text-ink">
              <MailCheck className="mt-0.5 h-5 w-5 flex-none text-primary" aria-hidden="true" />
              <div className="space-y-2">
                <p>We sent a link to <span className="font-medium">{email}</span>. Open it to confirm your account; it brings you back to this page, where you left off.</p>
                <p className="text-ink-soft">Already confirmed? <button type="button" className="font-medium text-primary underline" onClick={() => { setError(null); setMode("in"); }}>Sign in</button></p>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {/* These leave the page, so what the page needs to carry on is kept first. */}
              <div className="flex flex-col gap-3" onClickCapture={onLeave}>
                <GoogleSignInButton next={next} />
                {opts.microsoft && <MicrosoftSignInButton next={next} label="Continue with Microsoft" />}
                {opts.orcid && <OrcidButtonLink href={`/auth/orcid/start?next=${encodeURIComponent(next)}`}>Continue with ORCID</OrcidButtonLink>}
              </div>
              <OrDivider />
              <form onSubmit={submit} className="flex flex-col gap-3">
                {mode === "up" && <><RoleSwitch value={role} onChange={setRole} /><input type="hidden" name="role" value={role} /></>}
                {mode === "up" && <TextField label="Full name" name="full_name" autoComplete="name" required value={name} onChange={(e) => setName(e.target.value)} />}
                <TextField label="Email" name="email" type="email" autoComplete="email" inputMode="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
                {mode === "in" ? (
                  <PasswordField label="Password" name="password" autoComplete="current-password" required
                    labelAside={<Link href="/forgot-password" target="_blank" className="text-xs font-medium text-ink-soft hover:text-primary hover:underline">Forgot password?</Link>} />
                ) : (
                  <PasswordField label="Password" name="password" autoComplete="new-password" required minLength={8} hint="At least 8 characters." />
                )}
                <FormError>{error}</FormError>
                {mode === "in"
                  ? <SubmitButton pending={pending} pendingLabel="Signing in...">Sign in</SubmitButton>
                  : <SubmitButton pending={pending} pendingLabel="Creating account...">Create {ROLE_LABEL[role].toLowerCase()} account</SubmitButton>}
              </form>
              <p className="text-center text-sm text-ink-soft">
                {mode === "in" ? <>New to ToProt? <button type="button" className="font-medium text-primary underline" onClick={() => { setError(null); setMode("up"); }}>Create an account</button></>
                  : <>Have an account? <button type="button" className="font-medium text-primary underline" onClick={() => { setError(null); setMode("in"); }}>Sign in</button></>}
              </p>
              {mode === "up" && (
                <p className="type-caption text-center">By creating an account you agree to the <Link href="/terms" target="_blank" className="underline hover:text-primary">Terms</Link> and{" "}
                  <Link href="/privacy" target="_blank" className="underline hover:text-primary">Privacy Policy</Link>.</p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
