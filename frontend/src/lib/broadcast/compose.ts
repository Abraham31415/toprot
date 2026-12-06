import { SITE_NAME, SITE_URL } from "@/lib/site";
import { supportSender } from "@/lib/support/outbound";

// What one group email looks like. Plain text only. Product news carries the person's own unsubscribe link in the text and in the
// List-Unsubscribe headers (one click in Gmail and Apple Mail); service notices do not offer one.

export type BroadcastKind = "news" | "service";

/**
 * Group email goes out from BROADCAST_FROM_EMAIL (for example "ToProt <hello@toprot.org>"), or SUPPORT_FROM_EMAIL when that is not
 * set. Replies go to the support address, so they arrive in the admin inbox. Null when neither is a usable address.
 */
export function broadcastSender(env: Record<string, string | undefined> = process.env): { from: string; replyTo: string | null } | null {
  const support = supportSender(env);
  const own = supportSender({ SUPPORT_FROM_EMAIL: env.BROADCAST_FROM_EMAIL });
  const from = own ?? support;
  return from ? { from: from.from, replyTo: support?.address ?? from.address } : null;
}

/**
 * The first word of the person's name, for "{first_name}" in the message. "there" when there is no name. A name typed all in
 * capitals ("NDUHUKIRE") or all in small letters ("ann") is written "Nduhukire" / "Ann"; a name with its own mix of capitals
 * ("McDonald", "DeShawn") is kept as it is.
 */
export function firstName(name: string | null | undefined): string {
  const first = ((name ?? "").trim().split(/\s+/)[0] ?? "").replace(/[^\p{L}\p{M}'’.-]/gu, "").slice(0, 40);
  if (!first) return "there";
  const upper = first.toUpperCase();
  const lower = first.toLowerCase();
  if (upper === lower || (first !== upper && first !== lower)) return first;
  return lower.replace(/(^|[-'’.])(\p{L})/gu, (_, sep: string, letter: string) => sep + letter.toUpperCase());
}

export const unsubscribePage = (token: string, site = SITE_URL) => `${site}/unsubscribe/${token}`;
export const unsubscribeEndpoint = (token: string, site = SITE_URL) => `${site}/api/unsubscribe/${token}`;

/**
 * The text of one person's email: the message with {first_name} filled in, then a footer saying why they get it. token null means a
 * test copy, which shows where the person's own unsubscribe link will be.
 */
export function broadcastText(input: { body: string; kind: BroadcastKind; name: string | null; token: string | null }, site = SITE_URL): string {
  const text = input.body.replace(/\r\n/g, "\n").trim().replaceAll("{first_name}", firstName(input.name));
  const footer = input.kind === "news"
    ? `You get this because you have a ${SITE_NAME} account and receive product news.\nUnsubscribe: ${input.token ? unsubscribePage(input.token, site) : `${site}/unsubscribe/... (each person's own link)`}`
    : `This is a service message about your ${SITE_NAME} account. You get it whatever your email choices are.`;
  return `${text}\n\n--\n${footer}`;
}

/** List-Unsubscribe headers for product news (RFC 2369 and the one-click POST of RFC 8058). None for service notices or tests. */
export function broadcastHeaders(kind: BroadcastKind, token: string | null, site = SITE_URL): Record<string, string> {
  if (kind !== "news" || !token) return {};
  return { "List-Unsubscribe": `<${unsubscribeEndpoint(token, site)}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" };
}
