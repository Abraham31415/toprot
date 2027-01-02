"use server";

import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { friendlyAuthError } from "@/lib/auth-errors";
import { microsoftSignInEnabled } from "@/lib/auth/providers";
import { orcidConfigured } from "@/lib/orcid/orcid";
import { createAccount } from "@/app/register/actions";

// The sign-in panel that opens over a page (components/auth/sign-in-dialog.tsx). Unlike the login and sign-up pages these never redirect,
// so the person stays on the page they were using, with what they typed, and the action they asked for carries on.

export type InPlaceResult = { ok: true; onboarding?: boolean } | { ok: false; error: string };

/** The ways to sign in that are switched on, for the panel's buttons. */
export async function signInOptions(): Promise<{ microsoft: boolean; orcid: boolean }> {
  return { microsoft: await microsoftSignInEnabled().catch(() => false), orcid: orcidConfigured() };
}

/** Email and password. `onboarding`: the account has no account type yet, so the person chooses it first and then comes back. */
export async function signInHere(formData: FormData): Promise<InPlaceResult> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) return { ok: false, error: "Email and password are required." };
  try {
    const supabase = await createClient();
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return { ok: false, error: friendlyAuthError(error.message) };
  } catch {
    return { ok: false, error: "We could not reach the server. Check your connection and try again." };
  }
  const profile = await getCurrentProfile();
  return profile?.role ? { ok: true } : { ok: true, onboarding: true };
}

/** A new account. The confirmation email's link brings the person back to `next`, the page they were on. */
export async function signUpHere(formData: FormData): Promise<InPlaceResult> {
  const r = await createAccount(formData);
  return r?.error ? { ok: false, error: r.error } : { ok: true };
}
