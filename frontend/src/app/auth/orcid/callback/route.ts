import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { appOrigin } from "@/lib/app-origin";
import { STATE_COOKIE, exchangeCode } from "@/lib/orcid/orcid";
import { CALLBACK_PATH, orcidCallback } from "@/lib/orcid/callback";
import { linkOrcid } from "@/lib/orcid/link";
import { createOrcidAccount } from "@/lib/orcid/new-account";
import { isPlaceholderEmail } from "@/lib/auth/no-email";
import { recordSignupAttribution } from "@/lib/analytics/attribution";
import { PENDING_COOKIE, PENDING_MAX_AGE, PENDING_PATH, signPending } from "@/lib/orcid/pending";

// ORCID sends the researcher back here after signing in at orcid.org, to link an iD, to sign in with one, or to make an account with
// one (lib/orcid/callback.ts).
export async function GET(request: NextRequest) {
  const origin = await appOrigin(request.headers);
  const supabase = await createClient();
  const admin = createAdminClient();
  let held: string | null = null;
  let signInName: string | null = null;
  const path = await orcidCallback(new URL(request.url).searchParams, request.cookies.get(STATE_COOKIE)?.value, {
    currentUserId: async () => (await supabase.auth.getUser()).data.user?.id ?? null,
    exchange: async (code) => { const r = await exchangeCode(code, `${origin}${CALLBACK_PATH}`); signInName = r.name; return r; },
    link: (userId, orcid) => linkOrcid(admin, userId, orcid),
    accountFor: async (orcid) => ((await admin.from("profiles").select("id").eq("orcid_id", orcid).maybeSingle()).data?.id as string | undefined) ?? null,
    signIn: async (userId) => {
      // A one-time sign-in token for that account, used at once on this server to set the session cookies. It never leaves the server.
      const { data: u } = await admin.auth.admin.getUserById(userId);
      if (!u.user?.email) return false;
      const { data: link, error } = await admin.auth.admin.generateLink({ type: "magiclink", email: u.user.email });
      if (error || !link.properties?.hashed_token) return false;
      const { error: otpError } = await supabase.auth.verifyOtp({ type: "magiclink", token_hash: link.properties.hashed_token });
      return !otpError;
    },
    hold: (orcid) => { held = signPending(orcid); },
    create: async (orcid) => {
      const made = await createOrcidAccount(admin, orcid, signInName);
      if (made && made !== "email_taken") await recordSignupAttribution(made.userId);
      return made;
    },
    needsEmail: async (userId) => isPlaceholderEmail((await admin.auth.admin.getUserById(userId)).data.user?.email),
  });
  const res = NextResponse.redirect(`${origin}${path}`);
  res.cookies.delete({ name: STATE_COOKIE, path: "/auth/orcid" });
  if (held) res.cookies.set(PENDING_COOKIE, held, { httpOnly: true, secure: true, sameSite: "lax", maxAge: PENDING_MAX_AGE, path: PENDING_PATH });
  return res;
}
