import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { appOrigin } from "@/lib/app-origin";
import { STATE_COOKIE, decodeState, exchangeCode } from "@/lib/orcid/orcid";
import { linkOrcid } from "@/lib/orcid/link";

// ORCID sends the researcher back here. The iD is stored only when the state matches the one this browser started with,
// and only for the account that is signed in now.
export async function GET(request: NextRequest) {
  const origin = await appOrigin(request.headers);
  const params = new URL(request.url).searchParams;
  const saved = decodeState(request.cookies.get(STATE_COOKIE)?.value);
  const go = (status: string) => { const res = NextResponse.redirect(`${origin}/account?orcid=${status}`); res.cookies.delete({ name: STATE_COOKIE, path: "/account/orcid" }); return res; };
  if (params.get("error")) return go("cancelled");
  const code = params.get("code");
  if (!code || !saved || saved.purpose !== "link" || params.get("state") !== saved.state) return go("error");
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(`${origin}/login?next=/account`);
  try {
    const { orcid } = await exchangeCode(code, `${origin}/account/orcid/callback`);
    return go(await linkOrcid(createAdminClient(), user.id, orcid));
  } catch { return go("error"); }
}
