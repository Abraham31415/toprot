import type { ReactNode } from "react";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { AppFrame } from "./app-frame";
import { InAppShell } from "./in-app-shell";

/**
 * For public tools that are also in the signed-in sidebar (Literature, Citations, calculators). A signed-in person with a finished
 * account gets the app shell around the page, so opening one from the sidebar keeps the sidebar and the name and does not look
 * like a sign-out. Everyone else gets the page exactly as before. An account without a role is left on the public page
 * rather than sent to onboarding from a page that never required an account.
 */
export async function SignedInFrame({ children }: { children: ReactNode }) {
  const profile = await getCurrentProfile();
  if (!profile?.role) return <>{children}</>;
  return (
    <AppFrame>
      <InAppShell>{children}</InAppShell>
    </AppFrame>
  );
}
