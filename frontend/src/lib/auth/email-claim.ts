import { createHmac, timingSafeEqual } from "node:crypto";

// The link that confirms an email added to an account made with ORCID. It names the account and the address, lasts a day, and is
// signed on the server, so it cannot be edited or made for another account. ToProt checks it itself (rather than Supabase's own email
// change, which also asks the old address to confirm, and these accounts have none).

const DAY = 24 * 60 * 60;
const key = () => process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const mac = (body: string, k: string) => createHmac("sha256", k).update(`toprot-email-claim:${body}`).digest("base64url");

export function signEmailClaim(userId: string, email: string, now = Date.now(), k = key()): string | null {
  if (!k) return null;
  const body = Buffer.from(JSON.stringify({ u: userId, e: email.toLowerCase(), x: Math.floor(now / 1000) + DAY })).toString("base64url");
  return `${body}.${mac(body, k)}`;
}

export function readEmailClaim(token: string | null | undefined, now = Date.now(), k = key()): { userId: string; email: string } | null {
  if (!token || !k || token.length > 2000) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const want = Buffer.from(mac(body, k)), got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const o = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { u?: unknown; e?: unknown; x?: unknown };
    if (typeof o.u !== "string" || typeof o.e !== "string" || typeof o.x !== "number" || o.x * 1000 < now) return null;
    return { userId: o.u, email: o.e };
  } catch { return null; }
}
