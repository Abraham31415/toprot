import { createHmac, timingSafeEqual } from "node:crypto";
import { isValidOrcid } from "./orcid";

// An ORCID iD that ORCID itself confirmed at "Sign in with ORCID", but that no ToProt account has linked yet. It is held in this
// browser for a short while, signed so it cannot be edited, until the researcher logs in or creates an account. They are then
// asked whether to link it (/account/orcid/complete). Nothing is linked without that yes, so a shared computer cannot attach one
// person's iD to the next person's account by itself.

export const PENDING_COOKIE = "toprot_orcid_pending";
export const PENDING_PATH = "/account/orcid";
export const PENDING_MAX_AGE = 30 * 60;
export const COMPLETE_PATH = "/account/orcid/complete";

const sig = (body: string, key: string) => createHmac("sha256", key).update(`orcid-pending:${body}`).digest("base64url");

/** The cookie value for an iD ORCID returned, or null when there is no key to sign it with (ORCID not set up). */
export function signPending(orcid: string, now = Date.now(), key = process.env.ORCID_CLIENT_SECRET ?? ""): string | null {
  if (!key || !isValidOrcid(orcid)) return null;
  const body = `${orcid}.${Math.floor(now / 1000) + PENDING_MAX_AGE}`;
  return `${body}.${sig(body, key)}`;
}

/** The iD from a pending cookie, if the signature matches and it has not run out. */
export function readPending(raw: string | undefined, now = Date.now(), key = process.env.ORCID_CLIENT_SECRET ?? ""): string | null {
  if (!raw || !key) return null;
  const parts = raw.split(".");
  if (parts.length !== 3) return null;
  const [orcid, exp, mac] = parts;
  const want = Buffer.from(sig(`${orcid}.${exp}`, key));
  const got = Buffer.from(mac);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  if (!/^\d+$/.test(exp) || Number(exp) * 1000 < now) return null;
  return isValidOrcid(orcid) ? orcid : null;
}

/** Where to go after logging in: the page that asks to link, then on to the page first asked for. */
export function completePath(next: string | null | undefined): string {
  return next && next !== "/" ? `${COMPLETE_PATH}?next=${encodeURIComponent(next)}` : COMPLETE_PATH;
}
