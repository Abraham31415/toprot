import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { appOrigin } from "@/lib/app-origin";
import { safeNext } from "@/lib/collab/next-path";
import { isPlaceholderEmail } from "@/lib/auth/no-email";
import { readEmailClaim } from "@/lib/auth/email-claim";

// The link in the email that confirms an address for an account made with ORCID. Works only for the account that asked, while signed in.
export async function GET(request: NextRequest) {
  const origin = await appOrigin(request.headers);
  const url = new URL(request.url);
  const next = safeNext(url.searchParams.get("next"));
  const claim = readEmailClaim(url.searchParams.get("t"));
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return NextResponse.redirect(`${origin}/login?next=${encodeURIComponent(`${url.pathname}${url.search}`)}`);
  if (!claim || claim.userId !== user.id) return NextResponse.redirect(`${origin}/account/orcid/email?error=link`);
  if (!isPlaceholderEmail(user.email)) return NextResponse.redirect(`${origin}${next ?? "/dashboard"}`);
  const { error } = await createAdminClient().auth.admin.updateUserById(user.id, { email: claim.email, email_confirm: true });
  if (error) return NextResponse.redirect(`${origin}/account/orcid/email?error=${/already|registered|exists/i.test(error.message) ? "taken" : "failed"}`);
  return NextResponse.redirect(`${origin}${next ?? "/dashboard"}`);
}
