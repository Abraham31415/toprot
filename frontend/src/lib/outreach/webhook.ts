import { createHmac, timingSafeEqual } from "node:crypto";

// Resend signs its webhooks the Svix way: HMAC-SHA256 over "<svix-id>.<svix-timestamp>.<raw body>" with the base64 key after
// "whsec_", sent as one or more space-separated "v1,<base64>" values in svix-signature. See
// https://docs.svix.com/receiving/verifying-payloads/how-manual. Events older or newer than five minutes are refused (replays).

const TOLERANCE_S = 5 * 60;

export function verifyResendWebhook(raw: string, headers: Headers, secret: string | undefined, now = Date.now()): boolean {
  if (!secret || !secret.startsWith("whsec_")) return false;
  const id = headers.get("svix-id"); const ts = headers.get("svix-timestamp"); const sig = headers.get("svix-signature");
  if (!id || !ts || !sig || !/^\d{1,12}$/.test(ts)) return false;
  if (Math.abs(now / 1000 - Number(ts)) > TOLERANCE_S) return false;
  let key: Buffer;
  try { key = Buffer.from(secret.slice(6), "base64"); } catch { return false; }
  if (key.length === 0) return false;
  const want = createHmac("sha256", key).update(`${id}.${ts}.${raw}`).digest();
  return sig.split(" ").some((part) => {
    const [v, b64] = part.split(",", 2);
    if (v !== "v1" || !b64) return false;
    const got = Buffer.from(b64, "base64");
    return got.length === want.length && timingSafeEqual(got, want);
  });
}

export type ResendEvent = { kind: "delivered" | "bounced" | "complained"; emailId: string; permanent: boolean } | null;

/** The parts of a Resend event that outreach uses, or null for any other event. */
export function readResendEvent(body: unknown): ResendEvent {
  const b = body as { type?: unknown; data?: { email_id?: unknown; bounce?: { type?: unknown } } } | null;
  const id = typeof b?.data?.email_id === "string" ? b.data.email_id.slice(0, 200) : null;
  if (!id) return null;
  if (b!.type === "email.delivered") return { kind: "delivered", emailId: id, permanent: false };
  if (b!.type === "email.complained") return { kind: "complained", emailId: id, permanent: true };
  if (b!.type === "email.bounced") return { kind: "bounced", emailId: id, permanent: b!.data!.bounce?.type !== "Temporary" && b!.data!.bounce?.type !== "Transient" };
  return null;
}
