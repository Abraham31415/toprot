import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { appOrigin } from "@/lib/app-origin";
import { CLOUD_CALLBACK_PATH, CLOUD_STATE_COOKIE } from "@/lib/cloud/providers";
import { cloudCallback } from "@/lib/cloud/callback";

// Google or Microsoft sends the researcher back here with a code, which is exchanged for tokens that are sealed and stored.
export async function GET(request: NextRequest) {
  const origin = await appOrigin(request.headers);
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const to = await cloudCallback(request.nextUrl.searchParams, request.cookies.get(CLOUD_STATE_COOKIE)?.value, {
    userId: user?.id ?? null, db: createAdminClient(), redirectUri: `${origin}${CLOUD_CALLBACK_PATH}`,
  });
  const res = NextResponse.redirect(`${origin}${to}`);
  res.cookies.set(CLOUD_STATE_COOKIE, "", { httpOnly: true, secure: true, sameSite: "lax", maxAge: 0, path: "/account/cloud" });
  return res;
}
