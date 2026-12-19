import { broadcastHeaders, unsubscribePage } from "@/lib/broadcast/compose";
import { SITE_URL } from "@/lib/site";
import { supportSender } from "@/lib/support/outbound";

// What one outreach email looks like. Plain text: the approved draft with {link} replaced by the campaign's link, then who it is
// from, ToProt's postal address and the person's own unsubscribe link. The same link is in the List-Unsubscribe headers (one click
// in Gmail and Apple Mail). Replies go to the support inbox.

export type OutreachSender = { from: string; replyTo: string; name: string; postal: string };

/** Everything outreach needs before it may send, or the list of settings that are missing. */
export function outreachSender(env: Record<string, string | undefined> = process.env): { ok: true; sender: OutreachSender } | { ok: false; missing: string[] } {
  const missing: string[] = [];
  const from = supportSender({ SUPPORT_FROM_EMAIL: env.OUTREACH_FROM_EMAIL }) ?? supportSender({ SUPPORT_FROM_EMAIL: env.BROADCAST_FROM_EMAIL });
  const support = supportSender(env);
  const name = (env.OUTREACH_SENDER_NAME ?? "").trim();
  const postal = (env.OUTREACH_POSTAL_ADDRESS ?? "").replace(/\s*\\n\s*/g, "\n").trim();
  if (!env.RESEND_API_KEY) missing.push("RESEND_API_KEY");
  if (!from) missing.push("OUTREACH_FROM_EMAIL");
  if (!support) missing.push("SUPPORT_FROM_EMAIL");
  if (name.length < 2 || name.length > 80) missing.push("OUTREACH_SENDER_NAME");
  if (postal.length < 10 || postal.length > 300) missing.push("OUTREACH_POSTAL_ADDRESS");
  if (missing.length) return { ok: false, missing };
  return { ok: true, sender: { from: from!.from, replyTo: support!.address, name, postal } };
}

export const campaignLink = (slug: string, site = SITE_URL) =>
  `${site}/?utm_source=outreach&utm_medium=email&utm_campaign=${encodeURIComponent(slug)}`;

export function outreachText(input: { body: string; token: string; campaign: string; sender: OutreachSender }, site = SITE_URL): string {
  const body = input.body.replace(/\r\n/g, "\n").trim().replace("{link}", campaignLink(input.campaign, site)).replaceAll("{link}", "");
  const host = site.replace(/^https?:\/\//, "");
  return `${body}\n${input.sender.name}\nToProt (${host})\n\n--\n${input.sender.postal}\nThis is a one-off introduction to ToProt with at most one follow-up. To get no more emails from us: ${unsubscribePage(input.token, site)}`;
}

export const outreachHeaders = (token: string, site = SITE_URL) => broadcastHeaders("news", token, site);
