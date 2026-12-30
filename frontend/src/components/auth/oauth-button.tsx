"use client";

import { useState, type ReactNode } from "react";
import { createClient } from "@/lib/supabase/client";
import { FormError } from "@/components/auth/fields";
import { SOCIAL_BUTTON } from "@/components/auth/social-button";
import { rememberReturnPath } from "@/app/auth/actions";

type Provider = "google" | "azure";

const NAME: Record<Provider, string> = { google: "Google", azure: "Microsoft" };
// Microsoft gives Supabase the person's email only when "email" is asked for, and their name with "profile"
// (Supabase adds "openid" itself).
const SCOPES: Partial<Record<Provider, string>> = { azure: "email profile" };

/** A button that signs in through Supabase with Google or Microsoft. `next`: a path from safeNext to return to afterwards. */
export function OAuthSignInButton({ provider, label, icon, next }: { provider: Provider; label: string; icon: ReactNode; next?: string | null }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleClick() {
    setError(null);
    setPending(true);
    try {
      // The return path goes in a cookie, so the address the provider returns to is always the plain callback.
      if (next) await rememberReturnPath(next).catch(() => undefined);
      const supabase = createClient();
      const scopes = SCOPES[provider];
      const { error } = await supabase.auth.signInWithOAuth({
        provider,
        options: { redirectTo: `${window.location.origin}/auth/callback`, ...(scopes ? { scopes } : {}) },
      });
      if (error) {
        setError(error.message);
        setPending(false);
      }
      // On success the browser is redirected to the provider, so nothing else to do here.
    } catch {
      setError(`We could not reach ${NAME[provider]} sign-in. Check your connection and try again.`);
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={handleClick}
        disabled={pending}
        aria-busy={pending || undefined}
        className={`${SOCIAL_BUTTON} w-full`}
      >
        {icon}
        {pending ? "Redirecting..." : label}
      </button>
      <FormError>{error}</FormError>
    </div>
  );
}
