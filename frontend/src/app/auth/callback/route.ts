import { createClient } from "@/lib/supabase/server";
import { recordSignupAttribution } from "@/lib/analytics/attribution";
import { appOrigin } from "@/lib/app-origin";
import { safeNext } from "@/lib/collab/next-path";
import { NextResponse, type NextRequest } from "next/server";

// Where Supabase sends people back after confirming an email, resetting a password or signing in with Google. `next` comes from the
// address, so anyone can write it: it is used only when it is one of our own signed-in pages (safeNext). Before this check, a value such
// as `@evil.test` turned `${origin}${next}` into a link to another site.
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const next = safeNext(searchParams.get("next"));
  const origin = await appOrigin();

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      // A first sign-in with Google or a first confirmed email creates the account moments earlier: credit it to its campaign.
      const { data: { user } } = await supabase.auth.getUser();
      if (user && Date.now() - new Date(user.created_at).getTime() < 15 * 60_000) await recordSignupAttribution(user.id);
      // Without a destination, the home page sends signed-in people to their dashboard (or to onboarding).
      return NextResponse.redirect(`${origin}${next ?? "/"}`);
    }
  }

  return NextResponse.redirect(`${origin}/login?error=confirmation_failed`);
}
