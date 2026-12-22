import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { appOrigin } from "@/lib/app-origin";
import { STATE_COOKIE, authorizeUrl, encodeState, orcidConfigured } from "@/lib/orcid/orcid";
import { CALLBACK_PATH } from "@/lib/orcid/callback";

// Starts linking: sends a signed-in researcher to ORCID with a one-time state that the callback checks.
export async function GET(request: NextRequest) {
  const origin = await appOrigin(request.headers);
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(`${origin}/login?next=/account`);
  if (!orcidConfigured()) return NextResponse.redirect(`${origin}/account?orcid=off`);
  const state = randomBytes(24).toString("hex");
  const res = NextResponse.redirect(authorizeUrl(state, `${origin}${CALLBACK_PATH}`));
  res.cookies.set(STATE_COOKIE, encodeState(state, "link"), { httpOnly: true, secure: true, sameSite: "lax", maxAge: 600, path: "/auth/orcid" });
  return res;
}
