"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { appOrigin } from "@/lib/app-origin";
import { safeNext } from "@/lib/collab/next-path";
import { checkRateLimit } from "@/lib/rate-limit";
import { sendEmail } from "@/lib/email/send";
import { isPlaceholderEmail } from "@/lib/auth/no-email";
import { signEmailClaim } from "@/lib/auth/email-claim";
import { PENDING_COOKIE, PENDING_MAX_AGE, PENDING_PATH, completePath, signPending } from "@/lib/orcid/pending";

export type AddEmailState = { error?: string; sent?: string } | undefined;

/** Emails a confirmation link to the address an account made with ORCID wants to use. The address changes when it is opened. */
export async function sendEmailConfirmation(_prev: AddEmailState, form: FormData): Promise<AddEmailState> {
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return { error: "Sign in again to continue." };
  if (!isPlaceholderEmail(user.email)) return { error: "Your account already has an email. Change it in Account settings." };
  const email = String(form.get("email") ?? "").trim().toLowerCase().slice(0, 254);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || isPlaceholderEmail(email)) return { error: "Enter a valid email address." };
  if (!checkRateLimit(`orcid-email:${user.id}`, { limit: 5, windowMs: 3600_000 }).ok) return { error: "Too many emails sent. Try again in an hour." };
  const token = signEmailClaim(user.id, email);
  if (!token) return { error: "This could not be sent just now. Try again later." };
  const next = safeNext(form.get("next"));
  const link = `${await appOrigin()}/account/orcid/email/confirm?t=${encodeURIComponent(token)}${next ? `&next=${encodeURIComponent(next)}` : ""}`;
  const r = await sendEmail({
    to: email,
    subject: "Confirm your email for ToProt",
    text: `Open this link to add this email to your ToProt account, which you made with ORCID:\n${link}\n\nThe link works for a day, while you are signed in to ToProt. If you did not ask for this, you can ignore this email.`,
  });
  if (r.status !== "provider_accepted") return { error: "The email could not be sent just now. Check the address and try again." };
  return { sent: email };
}

/**
 * For someone who already had a ToProt account and made a second one by signing in with ORCID: removes the new, empty account and
 * keeps the iD so it can be linked to their own account once they log in. Only for an account made with ORCID that has no email
 * yet and no projects.
 */
export async function switchToExistingAccount(form: FormData): Promise<void> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  if (!isPlaceholderEmail(user.email) || user.user_metadata?.orcid_signup !== true) redirect("/account");
  const admin = createAdminClient();
  const [{ count }, { data: profile }] = await Promise.all([
    admin.from("studies").select("id", { count: "exact", head: true }).eq("owner_id", user.id),
    admin.from("profiles").select("orcid_id").eq("id", user.id).maybeSingle(),
  ]);
  if ((count ?? 0) > 0) redirect("/account/orcid/email?error=has_projects");
  const held = profile?.orcid_id ? signPending(profile.orcid_id as string) : null;
  const { error } = await admin.auth.admin.deleteUser(user.id);
  if (error) redirect("/account/orcid/email?error=not_removed");
  await supabase.auth.signOut({ scope: "local" }).catch(() => {});
  const store = await cookies();
  if (held) store.set(PENDING_COOKIE, held, { httpOnly: true, secure: true, sameSite: "lax", maxAge: PENDING_MAX_AGE, path: PENDING_PATH });
  redirect(`/login?error=orcid_existing&next=${encodeURIComponent(completePath(safeNext(form.get("next"))))}`);
}
