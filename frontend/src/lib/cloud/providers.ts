// Google Drive and OneDrive connections (plan PR 36). Each provider is switched on by its own client ID and secret; without them the
// Account page says the connection is not switched on yet.
//
// Google asks only for drive.file: ToProt sees the files a person picks or the files ToProt saves for them, never the rest of their
// Drive. Microsoft has no such narrow permission for ordinary apps, so OneDrive asks for Files.ReadWrite; ToProt only opens files the
// person picks or files it saved.

export type Provider = "google" | "microsoft";
export const PROVIDERS: Provider[] = ["google", "microsoft"];
export const PROVIDER_NAME: Record<Provider, string> = { google: "Google Drive", microsoft: "OneDrive" };
export const isProvider = (v: unknown): v is Provider => v === "google" || v === "microsoft";

const GOOGLE_SCOPES = ["openid", "email", "profile", "https://www.googleapis.com/auth/drive.file"];
const MICROSOFT_SCOPES = ["openid", "email", "profile", "offline_access", "User.Read", "Files.ReadWrite"];

type Env = { id: string; secret: string };
function creds(p: Provider): Env | null {
  const id = p === "google" ? process.env.GOOGLE_DRIVE_CLIENT_ID : process.env.MICROSOFT_CLIENT_ID;
  const secret = p === "google" ? process.env.GOOGLE_DRIVE_CLIENT_SECRET : process.env.MICROSOFT_CLIENT_SECRET;
  return id && secret ? { id, secret } : null;
}
export const providerConfigured = (p: Provider) => creds(p) !== null;

const AUTHORIZE: Record<Provider, string> = {
  google: "https://accounts.google.com/o/oauth2/v2/auth",
  microsoft: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
};
const TOKEN: Record<Provider, string> = {
  google: "https://oauth2.googleapis.com/token",
  microsoft: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
};

export const CLOUD_CALLBACK_PATH = "/account/cloud/callback";
export const CLOUD_STATE_COOKIE = "toprot_cloud_state";

export function authorizeUrl(p: Provider, state: string, redirectUri: string): string {
  const c = creds(p);
  if (!c) throw new Error("not configured");
  const q = new URLSearchParams({ client_id: c.id, response_type: "code", redirect_uri: redirectUri, state });
  if (p === "google") {
    q.set("scope", GOOGLE_SCOPES.join(" "));
    q.set("access_type", "offline");
    q.set("prompt", "consent");
    q.set("include_granted_scopes", "true");
  } else {
    q.set("scope", MICROSOFT_SCOPES.join(" "));
    q.set("response_mode", "query");
    q.set("prompt", "select_account");
  }
  return `${AUTHORIZE[p]}?${q}`;
}

export class CloudError extends Error {
  constructor(message: string, readonly reconnect = false) { super(message); }
}

export type TokenSet = { accessToken: string; refreshToken: string | null; expiresAt: Date; scope: string; idToken: string | null };

async function tokenCall(p: Provider, body: Record<string, string>, f: typeof fetch): Promise<TokenSet> {
  const c = creds(p);
  if (!c) throw new CloudError(`${PROVIDER_NAME[p]} is not switched on for ToProt yet.`);
  const res = await f(TOKEN[p], {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ client_id: c.id, client_secret: c.secret, ...body }),
  }).catch(() => { throw new CloudError(`Could not reach ${PROVIDER_NAME[p]}. Try again shortly.`); });
  const j = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; id_token?: string; error?: string };
  if (!res.ok || !j.access_token) {
    const gone = j.error === "invalid_grant" || j.error === "interaction_required" || j.error === "consent_required";
    throw new CloudError(gone ? `${PROVIDER_NAME[p]} access has ended. Connect again on your Account page.` : `${PROVIDER_NAME[p]} did not accept the request.`, gone);
  }
  return { accessToken: j.access_token, refreshToken: j.refresh_token ?? null, expiresAt: new Date(Date.now() + (Number(j.expires_in) || 3600) * 1000), scope: j.scope ?? "", idToken: j.id_token ?? null };
}

export const exchangeCode = (p: Provider, code: string, redirectUri: string, f: typeof fetch = fetch) =>
  tokenCall(p, { grant_type: "authorization_code", code, redirect_uri: redirectUri }, f);

export const refreshAccess = (p: Provider, refreshToken: string, f: typeof fetch = fetch) =>
  tokenCall(p, { grant_type: "refresh_token", refresh_token: refreshToken, ...(p === "microsoft" ? { scope: MICROSOFT_SCOPES.join(" ") } : {}) }, f);

/** True when the person granted file access (Google lets people untick it on the consent screen). */
export function hasFileScope(p: Provider, scope: string): boolean {
  const s = scope.split(/\s+/).map((x) => x.toLowerCase());
  return p === "google" ? s.includes("https://www.googleapis.com/auth/drive.file") : s.some((x) => x === "files.readwrite" || x.endsWith("/files.readwrite"));
}

/** Who the account is, for showing "Connected as ...". */
export async function accountInfo(p: Provider, accessToken: string, f: typeof fetch = fetch): Promise<{ email: string | null; name: string | null }> {
  const url = p === "google" ? "https://openidconnect.googleapis.com/v1/userinfo" : "https://graph.microsoft.com/v1.0/me?$select=displayName,mail,userPrincipalName";
  const res = await f(url, { headers: { Authorization: `Bearer ${accessToken}` } }).catch(() => null);
  if (!res?.ok) return { email: null, name: null };
  const j = (await res.json().catch(() => ({}))) as { email?: string; name?: string; displayName?: string; mail?: string; userPrincipalName?: string };
  const email = p === "google" ? j.email : j.mail ?? j.userPrincipalName;
  const name = p === "google" ? j.name : j.displayName;
  return { email: typeof email === "string" ? email.slice(0, 320) : null, name: typeof name === "string" ? name.slice(0, 200) : null };
}

/** Lets Google know ToProt no longer needs access. Microsoft has no such call for one app; disconnecting forgets the tokens. */
export async function revoke(p: Provider, token: string, f: typeof fetch = fetch): Promise<void> {
  if (p !== "google") return;
  await f(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" } }).catch(() => {});
}

export function encodeState(state: string, provider: Provider, next: string): string { return JSON.stringify({ state, provider, next }); }
export function decodeState(raw: string | undefined): { state: string; provider: Provider; next: string } | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { state?: unknown; provider?: unknown; next?: unknown };
    if (typeof v.state !== "string" || !/^[0-9a-f]{48}$/.test(v.state) || !isProvider(v.provider)) return null;
    const next = typeof v.next === "string" && /^\/(account|studies\/[0-9a-f-]{36})(\/[\w-]*)*$/.test(v.next) ? v.next : "/account";
    return { state: v.state, provider: v.provider, next };
  } catch { return null; }
}
