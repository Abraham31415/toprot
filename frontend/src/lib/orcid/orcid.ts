// ORCID iDs and the ORCID sign-in ("OAuth") connection. ToProt only stores an iD that ORCID itself returned after the researcher
// signed in there, so a linked iD is verified. The connection is switched on by setting ORCID_CLIENT_ID and ORCID_CLIENT_SECRET
// (from ORCID's developer tools); ORCID_SANDBOX=1 uses ORCID's test site.

const ORCID_RE = /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/;

/** True for a well-formed ORCID iD whose last character is the ISO 7064 11,2 check digit of the other fifteen. */
export function isValidOrcid(id: string): boolean {
  if (!ORCID_RE.test(id)) return false;
  const digits = id.replace(/-/g, "");
  let total = 0;
  for (const ch of digits.slice(0, 15)) total = (total + Number(ch)) * 2;
  const r = (12 - (total % 11)) % 11;
  return digits[15] === (r === 10 ? "X" : String(r));
}

/** Accepts an iD typed or pasted as a URL ("https://orcid.org/0000-...") and returns the bare iD, or null. */
export function normalizeOrcid(input: string): string | null {
  const m = input.trim().toUpperCase().match(/(\d{4}-?\d{4}-?\d{4}-?\d{3}[\dX])$/);
  if (!m) return null;
  const raw = m[1].replace(/-/g, "");
  const id = `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}-${raw.slice(12)}`;
  return isValidOrcid(id) ? id : null;
}

/** The form ORCID asks everyone to display: the full https URL. */
export const orcidUrl = (id: string) => `https://orcid.org/${id}`;

export function orcidBase(): string { return process.env.ORCID_SANDBOX === "1" ? "https://sandbox.orcid.org" : "https://orcid.org"; }

export function orcidConfigured(): boolean { return !!(process.env.ORCID_CLIENT_ID && process.env.ORCID_CLIENT_SECRET); }

export type OrcidPurpose = "link" | "signin";

export function authorizeUrl(state: string, redirectUri: string): string {
  const q = new URLSearchParams({ client_id: process.env.ORCID_CLIENT_ID ?? "", response_type: "code", scope: "/authenticate", redirect_uri: redirectUri, state });
  return `${orcidBase()}/oauth/authorize?${q}`;
}

/** Exchanges the one-time code ORCID sent back for the signed-in researcher's iD and name. */
export async function exchangeCode(code: string, redirectUri: string, fetcher: typeof fetch = fetch): Promise<{ orcid: string; name: string | null }> {
  const res = await fetcher(`${orcidBase()}/oauth/token`, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: process.env.ORCID_CLIENT_ID ?? "", client_secret: process.env.ORCID_CLIENT_SECRET ?? "", grant_type: "authorization_code", code, redirect_uri: redirectUri }),
  });
  if (!res.ok) throw new Error(`ORCID did not accept the sign-in (${res.status}).`);
  const body = (await res.json()) as { orcid?: unknown; name?: unknown };
  const orcid = typeof body.orcid === "string" ? body.orcid : "";
  if (!isValidOrcid(orcid)) throw new Error("ORCID returned an iD that is not valid.");
  return { orcid, name: typeof body.name === "string" && body.name.trim() ? body.name.trim() : null };
}

/** The cookie that ties ORCID's reply to the request this browser started: a random state and what the sign-in is for. */
export const STATE_COOKIE = "toprot_orcid_state";
export function encodeState(state: string, purpose: OrcidPurpose, next = "/account"): string { return JSON.stringify({ state, purpose, next }); }
export function decodeState(raw: string | undefined): { state: string; purpose: OrcidPurpose; next: string } | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as Record<string, unknown>;
    if (typeof o.state !== "string" || o.state.length < 20) return null;
    const purpose = o.purpose === "signin" ? "signin" : o.purpose === "link" ? "link" : null;
    if (!purpose) return null;
    const next = typeof o.next === "string" && o.next.startsWith("/") && !o.next.startsWith("//") ? o.next : purpose === "signin" ? "/" : "/account";
    return { state: o.state, purpose, next };
  } catch { return null; }
}
