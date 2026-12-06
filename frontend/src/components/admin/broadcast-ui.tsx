import { Badge } from "./ui";

// Shared pieces of the group email pages (kept out of the page files, which may only export the page itself).

export type Counts = { total: number; queued: number; sending: number; sent: number; failed: number; skipped: number; unsubscribed: number; suspended: number; unconfirmed: number; cancelled: number; unsubscribed_after: number };
export type Quota = { day_used: number; day_limit: number; month_used: number; month_limit: number; blocked: boolean };

export const STATUS_LABEL = { draft: "Draft", sending: "Sending", sent: "Sent", cancelled: "Stopped" } as const;
const STATUS_TONE = { draft: "neutral", sending: "info", sent: "success", cancelled: "warning" } as const;
export type BroadcastStatus = keyof typeof STATUS_LABEL;

export const statusBadge = (s: BroadcastStatus) => <Badge tone={STATUS_TONE[s]}>{STATUS_LABEL[s]}</Badge>;
export const kindLabel = (k: string) => (k === "news" ? "Product news" : "Service notice");

/** How many emails may still go out today and this month, for the shared Resend allowance. */
export function quotaLeft(q: Quota): number {
  return Math.max(0, Math.min(q.day_limit - q.day_used, q.month_limit - q.month_used));
}

export function quotaLine(q: Quota): string {
  const f = (x: number) => x.toLocaleString("en-GB");
  return `Email allowance: ${f(q.day_used)} of ${f(q.day_limit)} used today (UTC), ${f(q.month_used)} of ${f(q.month_limit)} this month. Support replies, invitations and notifications use the same allowance.`;
}
