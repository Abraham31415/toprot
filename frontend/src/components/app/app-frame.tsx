import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { getCurrentProfile, getSessionUser } from "@/lib/supabase/profile";
import { createAdminClient } from "@/lib/supabase/admin";
import { AppShell, type ShellAccount } from "./app-shell";

/** Unread count for the Notifications badge. A failure here must never break the page, so it falls back to no badge. */
async function unreadFor(userId: string): Promise<number> {
  return Promise.resolve(createAdminClient().rpc("collab_unread_count", { p_actor: userId }))
    .then((r) => (typeof r.data === "number" ? r.data : 0))
    .catch(() => 0);
}

/** Whether the person reviews any project, so the menu shows Supervision. A failed lookup shows it rather than hide a page they need. */
async function reviewsAny(userId: string): Promise<boolean> {
  return Promise.resolve(createAdminClient().from("project_memberships").select("study_id", { count: "exact", head: true }).eq("user_id", userId).eq("role", "reviewer"))
    .then((r) => (r.error ? true : (r.count ?? 0) > 0))
    .catch(() => true);
}

async function loadAccount(): Promise<(ShellAccount & { hasRole: boolean }) | null> {
  const user = await getSessionUser();
  if (!user) return null;
  // The profile, the unread count and the reviewer check only need the user id, so they are fetched together.
  const [profile, unread, reviewer] = await Promise.all([getCurrentProfile(), unreadFor(user.id), reviewsAny(user.id)]);
  if (!profile) return null;
  return { fullName: profile.full_name, role: profile.role, unread, supervises: profile.role === "supervisor" || reviewer, hasRole: !!profile.role };
}

/** Sends signed-out people to sign in and new accounts to onboarding, once the account has loaded. */
async function AccountGate({ account }: { account: ReturnType<typeof loadAccount> }) {
  const a = await account;
  if (!a) redirect("/login");
  if (!a.hasRole) redirect("/onboarding");
  return null;
}

/**
 * Server wrapper for signed-in routes. It does not wait for the account: the shell renders at once and the name, role and
 * unread badge stream in, so a click moves to the new page (and its loading screen) straight away instead of holding the old
 * page until the account lookups finish.
 */
export function AppFrame({ children }: { children: ReactNode }) {
  const account = loadAccount();
  return (
    <AppShell account={account}>
      <Suspense fallback={null}>
        <AccountGate account={account} />
      </Suspense>
      {children}
    </AppShell>
  );
}
