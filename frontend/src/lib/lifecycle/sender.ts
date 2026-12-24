import { broadcastSender } from "@/lib/broadcast/compose";
import { senderFor, supportSender } from "@/lib/support/outbound";

// Who an automatic email comes from. Billing emails (a purchase receipt, plan and credit notices) come from the billing mailbox, so
// they read as billing mail and replies land in the billing inbox; every other automatic email comes from the group email sender.

/** The automatic emails in the "billing" group (lifecycle_templates.grp = 'billing'). */
export const BILLING_EMAILS: ReadonlySet<string> = new Set([
  "credits_bought", "paid_welcome", "paid_credits_low", "credits_expiring", "plan_cancelled", "plan_ended",
]);

export type LifecycleSender = { from: string; replyTo: string | null };

/**
 * The billing sender: BILLING_FROM_EMAIL when set, otherwise billing@ on SUPPORT_FROM_EMAIL's domain with the brand from its display
 * name ("ToProt Billing <billing@toprot.org>"). Replies go to the same address. Null when neither gives a usable address (for
 * example when SUPPORT_MAILBOXES leaves billing out).
 */
export function billingSender(env: Record<string, string | undefined> = process.env): LifecycleSender | null {
  const own = supportSender({ SUPPORT_FROM_EMAIL: env.BILLING_FROM_EMAIL });
  if (own) return { from: own.from, replyTo: own.address };
  const base = supportSender(env);
  if (!base) return null;
  const s = senderFor(`billing@${base.address.split("@")[1]}`, env);
  return s ? { from: s.from, replyTo: s.address } : null;
}

/** The sender for one automatic email: billing emails from billingSender(), the rest (and billing ones as a fallback) from broadcastSender(). */
export function lifecycleSender(key: string, env: Record<string, string | undefined> = process.env): LifecycleSender | null {
  return (BILLING_EMAILS.has(key) ? billingSender(env) : null) ?? broadcastSender(env);
}
