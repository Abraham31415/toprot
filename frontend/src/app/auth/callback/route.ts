import { createClient } from "@/lib/supabase/server";
import { recordSignupAttribution } from "@/lib/analytics/attribution";
import { NextResponse, type NextRequest } from "next/server";
import { safeNext } from "@/lib/collab/next-path";

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  // Only our own known paths: anything else (another site, "@evil.example") falls back to the home page.
  const next = safeNext(searchParams.get("next"));

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      // A first sign-in with Google or a first confirmed email creates the account moments earlier: credit it to its campaign.
      const { data: { user } } = await supabase.auth.getUser();
      if (user && Date.now() - new Date(user.created_at).getTime() < 15 * 60_000) await recordSignupAttribution(user.id);
      if (!next) return NextResponse.redirect(`${origin}/`);
      // A new Google account has no account type yet: choose it first, then carry on to where the person was going.
      const { data: profile } = user ? await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle() : { data: null };
      if (user && !profile?.role && next !== "/reset-password") return NextResponse.redirect(`${origin}/onboarding?next=${encodeURIComponent(next)}`);
      return NextResponse.redirect(`${origin}${next}`);
    }
  }

  return NextResponse.redirect(`${origin}/login?error=confirmation_failed`);
}
