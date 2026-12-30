import { createClient } from "@/lib/supabase/server";
import { recordSignupAttribution } from "@/lib/analytics/attribution";
import { appOrigin } from "@/lib/app-origin";
import { safeNext } from "@/lib/collab/next-path";
import { NextResponse, type NextRequest } from "next/server";
import { RETURN_COOKIE } from "@/lib/auth/return-path";
import { sendDueEmailsSoon } from "@/lib/lifecycle/kick";

// Where Supabase sends people back after confirming an email, resetting a password or signing in with Google or Microsoft. Anyone can write `next` in
// the address, so it (and the return cookie) is used only when safeNext accepts it as one of our own pages. Links are built on our own
// address (appOrigin), never on the Origin header the request supplies.
// The welcome email goes to accounts created in the last 3 days (lifecycle_claim in the database).
const WELCOME_WINDOW_MS = 3 * 24 * 60 * 60_000;

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  // Only our own known paths: anything else (another site, "@evil.example") falls back to the home page. The path comes from the
  // address (password reset) or from the cookie set before Google sign-in or sign-up (see lib/auth/return-path.ts).
  const next = safeNext(searchParams.get("next")) ?? safeNext(request.cookies.get(RETURN_COOKIE)?.value);
  // The cookie is used once, whatever happens.
  const go = (url: string) => { const res = NextResponse.redirect(url); if (request.cookies.has(RETURN_COOKIE)) res.cookies.delete(RETURN_COOKIE); return res; };
  const origin = await appOrigin(request.headers);

  // Google or Microsoft sent the person back without signing them in (cancelled, refused, or an email Microsoft has not verified).
  const providerError = searchParams.get("error");
  if (!code && providerError) return go(`${origin}/login?error=${providerErrorCode(providerError, searchParams)}`);

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      // A first sign-in with Google or a first confirmed email creates the account moments earlier: credit it to its campaign.
      const { data: { user } } = await supabase.auth.getUser();
      if (user && Date.now() - new Date(user.created_at).getTime() < 15 * 60_000) await recordSignupAttribution(user.id);
      const { data: profile } = user ? await supabase.from("profiles").select("role, full_name").eq("id", user.id).maybeSingle() : { data: null };
      // Google sends a full name; Microsoft sends only "name". A new account made either way starts with the name it was given.
      const givenName = user && profile && !profile.full_name ? nameFromProvider(user.user_metadata) : null;
      if (user && givenName) await supabase.from("profiles").update({ full_name: givenName }).eq("id", user.id);
      // Someone who signed up with email and password chose their account type on the sign-up form, so they never pass through
      // onboarding, where the welcome email is otherwise sent. Confirming the email is their first sign-in: send the welcome now
      // (when it is switched on in the admin console). Repeating this is harmless, because each automatic email goes once.
      if (user && profile?.role && next !== "/reset-password" && Date.now() - new Date(user.created_at).getTime() < WELCOME_WINDOW_MS) {
        sendDueEmailsSoon(user.id);
      }
      if (!next) return go(`${origin}/`);
      // A new Google account has no account type yet: choose it first, then carry on to where the person was going.
      if (user && !profile?.role && next !== "/reset-password") return go(`${origin}/onboarding?next=${encodeURIComponent(next)}`);
      return go(`${origin}${next}`);
    }
  }

  return go(`${origin}/login?error=confirmation_failed`);
}

/** The ?error= code the login page shows for a sign-in the provider did not finish. */
function providerErrorCode(error: string, params: URLSearchParams): string {
  const code = params.get("error_code") ?? "";
  const description = (params.get("error_description") ?? "").toLowerCase();
  if (code === "provider_email_needs_verification" || description.includes("unverified email")) return "oauth_email_unverified";
  if (error === "access_denied") return "oauth_cancelled";
  return "oauth_failed";
}

/** The person's name as the provider gave it, or null. */
function nameFromProvider(meta: Record<string, unknown> | undefined): string | null {
  const raw = meta?.full_name ?? meta?.name;
  if (typeof raw !== "string") return null;
  const name = raw.replace(/\s+/g, " ").trim().slice(0, 120);
  return name && !name.includes("@") ? name : null;
}
