"use client";

import { OAuthSignInButton } from "@/components/auth/oauth-button";
import { MicrosoftIcon } from "@/components/auth/social-button";

/** "Sign in with Microsoft" (personal, work or university accounts). Shown only when the Azure provider is on in Supabase. */
export function MicrosoftSignInButton({ next, label = "Sign in with Microsoft" }: { next?: string | null; label?: string }) {
  return <OAuthSignInButton provider="azure" label={label} icon={<MicrosoftIcon />} next={next} />;
}
