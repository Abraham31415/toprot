// Shapes the campaign pages read from the database.

export type Counts = { first_queued: number; first_sent: number; follow_up_queued: number; follow_up_sent: number; failed: number; skipped: number; delivered: number; bounced: number; complained: number; replied: number; unsubscribed: number };
export type Room = { today: number; daily_max: number; reserve: number; room: number; quota: { day_used: number; day_limit: number } };
export const STATUS: Record<string, [string, "neutral" | "success" | "warning" | "danger" | "info"]> = {
  draft: ["Not started", "neutral"], sending: ["Sending", "info"], paused: ["Paused", "warning"], finished: ["Finished", "success"], cancelled: ["Cancelled", "danger"],
};
