import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { appOrigin } from "@/lib/app-origin";
import { secretsConfigured } from "@/lib/crypto/secrets";
import { CLOUD_CALLBACK_PATH, CLOUD_STATE_COOKIE, authorizeUrl, decodeState, encodeState, isProvider, providerConfigured } from "@/lib/cloud/providers";

// Starts connecting Google Drive or OneDrive: sends a signed-in researcher to the provider with a one-time state the callback checks.
export async function GET(request: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const origin = await appOrigin(request.headers);
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(`${origin}/login?next=/account`);
  if (!isProvider(provider) || !providerConfigured(provider) || !secretsConfigured()) return NextResponse.redirect(`${origin}/account?cloud=off`);
  const state = randomBytes(24).toString("hex");
  // The page to come back to; anything unexpected falls back to the Account page.
  const next = decodeState(encodeState(state, provider, request.nextUrl.searchParams.get("next") ?? "/account"))!.next;
  const res = NextResponse.redirect(authorizeUrl(provider, state, `${origin}${CLOUD_CALLBACK_PATH}`));
  res.cookies.set(CLOUD_STATE_COOKIE, encodeState(state, provider, next), { httpOnly: true, secure: true, sameSite: "lax", maxAge: 600, path: "/account/cloud" });
  return res;
}
