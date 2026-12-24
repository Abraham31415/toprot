"use server";

import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { appOrigin } from "@/lib/app-origin";
import { friendlyAuthError } from "@/lib/auth-errors";
import { confirmationMatches, deletionBlockers, signedInRecently } from "@/lib/account/deletion";
import { filesToRemove, loadDeletionFacts, removeFiles } from "@/lib/account/server";
import { isProvider, PROVIDER_NAME } from "@/lib/cloud/providers";
import { removeConnection } from "@/lib/cloud/tokens";
import { isPlaceholderEmail } from "@/lib/auth/no-email";

export type FormState = { error?: string; ok?: string } | undefined;

const text = (v: FormDataEntryValue | null, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

async function signedIn() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return { supabase, user };
}

/** Checks a password without touching the browser's session: a separate client that keeps nothing, signed out straight after. */
async function passwordIsRight(email: string, password: string): Promise<boolean> {
  const probe = createSupabaseClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { error } = await probe.auth.signInWithPassword({ email, password });
  if (error) return false;
  await probe.auth.signOut({ scope: "local" }).catch(() => {});
  return true;
}

const hasPassword = (identities: { provider: string }[] | undefined) => (identities ?? []).some((i) => i.provider === "email");

export async function saveProfile(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, user } = await signedIn();
  if (!user) return { error: "Sign in again to continue." };
  const fullName = text(form.get("full_name"), 200);
  const institution = text(form.get("institution"), 200) || null;
  if (!fullName) return { error: "Enter your name." };
  const { error } = await supabase.from("profiles").update({ full_name: fullName, institution }).eq("id", user.id);
  if (error) return { error: "Your details could not be saved. Try again." };
  revalidatePath("/", "layout");
  return { ok: "Saved." };
}

/** Removes the researcher's own ORCID link. Linking again goes through ORCID's sign-in. */
export async function unlinkOrcid(): Promise<FormState> {
  const { supabase, user } = await signedIn();
  if (!user) return { error: "Sign in again to continue." };
  // An account made with ORCID that has no email yet has no other way in.
  if (isPlaceholderEmail(user.email)) return { error: "ORCID is the only way into this account. Add your email first, then you can unlink it." };
  const { error } = await supabase.from("profiles").update({ orcid_id: null, orcid_verified_at: null }).eq("id", user.id);
  if (error) return { error: "Your ORCID iD could not be removed. Try again." };
  revalidatePath("/", "layout");
  return { ok: "Your ORCID iD is no longer linked." };
}

/** Disconnects Google Drive or OneDrive. Files already copied into ToProt stay; files in the cloud are not touched. */
export async function disconnectCloud(provider: string): Promise<FormState> {
  const { user } = await signedIn();
  if (!user) return { error: "Sign in again to continue." };
  if (!isProvider(provider)) return { error: "Unknown connection." };
  try {
    await removeConnection(createAdminClient(), user.id, provider);
  } catch {
    return { error: `${PROVIDER_NAME[provider]} could not be disconnected. Try again.` };
  }
  revalidatePath("/account");
  return { ok: `${PROVIDER_NAME[provider]} is disconnected.` };
}

export async function changeEmail(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, user } = await signedIn();
  if (!user) return { error: "Sign in again to continue." };
  const email = text(form.get("email"), 320).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Enter a valid email address." };
  if (email === user.email?.toLowerCase()) return { error: "That is already your email address." };
  const origin = await appOrigin();
  const { error } = await supabase.auth.updateUser({ email }, { emailRedirectTo: `${origin}/auth/callback?next=/account` });
  if (error) return { error: friendlyAuthError(error.message) };
  return { ok: `We sent a confirmation link to ${email}. Your address changes once you open it. Check your current inbox too: it may need confirming there as well.` };
}

export async function changePassword(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, user } = await signedIn();
  if (!user?.email) return { error: "Sign in again to continue." };
  const current = form.get("current_password");
  const next = form.get("new_password");
  if (typeof next !== "string" || next.length < 8) return { error: "The new password must be at least 8 characters." };
  if (next.length > 72) return { error: "The new password must be at most 72 characters." };
  if (next !== form.get("confirm_password")) return { error: "The two new passwords do not match." };
  // People who signed up with Google have no password yet; they may set one, having just signed in.
  if (hasPassword(user.identities)) {
    if (typeof current !== "string" || !current || !(await passwordIsRight(user.email, current))) return { error: "Your current password is not right." };
  } else if (!signedInRecently(user.last_sign_in_at)) {
    return { error: "For your security, sign out and sign in again with Google, then set a password within 30 minutes." };
  }
  const { error } = await supabase.auth.updateUser({ password: next });
  if (error) return { error: friendlyAuthError(error.message) };
  return { ok: "Your password has been changed." };
}

/**
 * Deletes the signed-in person's account and everything that belongs only to them (see the account page for the list). The database does
 * the work through ON DELETE CASCADE / SET NULL when the auth user is removed; files in storage are removed afterwards.
 */
export async function deleteAccount(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, user } = await signedIn();
  if (!user?.email) return { error: "Sign in again to continue." };
  if (!confirmationMatches(form.get("confirm_email"), user.email)) return { error: "Type your email address exactly as shown to confirm." };
  if (hasPassword(user.identities)) {
    const password = form.get("password");
    if (typeof password !== "string" || !password || !(await passwordIsRight(user.email, password))) return { error: "Your password is not right." };
  } else if (!signedInRecently(user.last_sign_in_at)) {
    return { error: "For your security, sign out and sign in again with Google, then delete your account within 30 minutes." };
  }

  const db = createAdminClient();
  let folders: { bucket: string; prefix: string }[];
  try {
    const blockers = deletionBlockers(await loadDeletionFacts(db, user.id));
    if (blockers.length > 0) return { error: blockers.join(" ") };
    const { data: owned, error } = await db.from("studies").select("id").eq("owner_id", user.id);
    if (error) throw new Error(error.message);
    folders = await filesToRemove(db, user.id, (owned ?? []).map((s) => s.id as string));
  } catch (e) {
    console.error(JSON.stringify({ evt: "account_delete_prepare_error", msg: (e as Error).message.slice(0, 200) }));
    return { error: "Your account could not be deleted just now. Nothing was changed. Try again, or write to us." };
  }

  const { error } = await db.auth.admin.deleteUser(user.id);
  if (error) {
    console.error(JSON.stringify({ evt: "account_delete_error", msg: error.message.slice(0, 200) }));
    return { error: "Your account could not be deleted just now. Nothing was changed. Try again, or write to us." };
  }
  // The account is gone; files left behind are only logged, so the person is not told it failed when it did not.
  const failed = await removeFiles(db, folders).catch(() => -1);
  if (failed !== 0) console.error(JSON.stringify({ evt: "account_delete_files_left", user: user.id, failed }));
  await supabase.auth.signOut({ scope: "local" }).catch(() => {});
  redirect("/");
}
