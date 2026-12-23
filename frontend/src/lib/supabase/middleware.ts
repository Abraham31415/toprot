import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { needsLogin, safeNext } from "@/lib/collab/next-path";

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  // getClaims() refreshes the session cookie if it has expired and verifies the access token. With asymmetric signing keys it
  // checks the signature locally instead of calling the Auth server, which keeps a round trip off every page and navigation;
  // with the older shared-secret keys it falls back to asking the Auth server, as getUser() did.
  const { data: claims } = await supabase.auth.getClaims();
  const user = claims?.claims.sub ? { id: claims.claims.sub } : null;

  // A signed-out visitor opening a signed-in page (often from an emailed link) is sent to sign in and then brought back to that page.
  // Only page loads (GET): a form or server action posted after the session ended is left to the page, which answers it as before.
  if (!user && request.method === "GET" && needsLogin(request.nextUrl.pathname)) {
    const next = safeNext(request.nextUrl.pathname + request.nextUrl.search);
    const login = new URL("/login", request.url);
    if (next) login.searchParams.set("next", next);
    const redirect = NextResponse.redirect(login, 307);
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  }

  // A suspended account is stopped on every page and action. The row is readable only by its owner, so this uses the signed-in
  // person's own session, and a lookup failure never locks anyone out. Webhooks, sign-out and the notice page are exempt, and so
  // are link prefetches: they only warm a page's loading screen, and the real visit that follows is checked.
  const isPrefetch = request.headers.get("next-router-prefetch") === "1" || /prefetch/i.test(request.headers.get("sec-purpose") ?? request.headers.get("purpose") ?? "");
  const atHome = request.nextUrl.pathname === "/" && request.method === "GET";
  if (user && !isPrefetch && !/^\/(?:suspended|logout|auth|api)(?:\/|$)/.test(request.nextUrl.pathname)) {
    // On the home page a signed-in person is sent to their workspace here, so the home page itself can be served from cache.
    const [{ data: suspended }, home] = await Promise.all([
      supabase.from("account_suspensions").select("user_id").eq("user_id", user.id).maybeSingle(),
      atHome ? supabase.from("profiles").select("role").eq("id", user.id).maybeSingle() : Promise.resolve(null),
    ]);
    if (suspended) {
      const redirect = NextResponse.redirect(new URL("/suspended", request.url), 303);
      response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
      return redirect;
    }
    const profile = home?.data as { role?: string | null } | null | undefined;
    if (atHome && profile) {
      const to = !profile.role ? "/onboarding" : profile.role === "supervisor" ? "/supervisor" : "/dashboard";
      const redirect = NextResponse.redirect(new URL(to, request.url), 307);
      response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
      return redirect;
    }
  }

  return response;
}
