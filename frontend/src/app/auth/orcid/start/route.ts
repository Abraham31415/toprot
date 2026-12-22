import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { appOrigin } from "@/lib/app-origin";
import { safeNext } from "@/lib/collab/next-path";
import { STATE_COOKIE, authorizeUrl, encodeState, orcidConfigured } from "@/lib/orcid/orcid";
import { CALLBACK_PATH } from "@/lib/orcid/callback";

// "Sign in with ORCID" on the log-in page: for accounts that have linked their ORCID iD in Account settings.
export async function GET(request: NextRequest) {
  const origin = await appOrigin(request.headers);
  if (!orcidConfigured()) return NextResponse.redirect(`${origin}/login`);
  const next = safeNext(new URL(request.url).searchParams.get("next")) ?? "/";
  const state = randomBytes(24).toString("hex");
  const res = NextResponse.redirect(authorizeUrl(state, `${origin}${CALLBACK_PATH}`));
  res.cookies.set(STATE_COOKIE, encodeState(state, "signin", next), { httpOnly: true, secure: true, sameSite: "lax", maxAge: 600, path: "/auth/orcid" });
  return res;
}
