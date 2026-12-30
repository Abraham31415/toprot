// Which sign-in providers are switched on in Supabase (Authentication > Providers). Supabase's public settings endpoint lists them
// as `external: { google: true, azure: false, ... }`, so a button for a provider that is not switched on yet is simply not shown,
// instead of sending people to an error page. The answer is kept for five minutes; if Supabase cannot be reached the button hides.

export type ExternalProviders = Record<string, boolean>;

export async function externalProviders(): Promise<ExternalProviders> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return {};
  try {
    const res = await fetch(`${url.replace(/\/+$/, "")}/auth/v1/settings`, {
      headers: { apikey: key },
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return {};
    const body = (await res.json()) as { external?: unknown };
    const ext = body.external;
    if (!ext || typeof ext !== "object") return {};
    return Object.fromEntries(Object.entries(ext as Record<string, unknown>).map(([k, v]) => [k, v === true]));
  } catch {
    return {};
  }
}

/** "Sign in with Microsoft" uses Supabase's Azure provider, which covers personal Microsoft accounts and work or university ones. */
export async function microsoftSignInEnabled(): Promise<boolean> {
  return (await externalProviders()).azure === true;
}
