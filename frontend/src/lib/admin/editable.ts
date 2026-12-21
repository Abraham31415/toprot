// The settings an administrator may change from the console, with their units. Values are stored in the unit the database uses
// (for example micro-USD) and shown in the unit people think in (USD), so each has a scale.

export const EDITABLE = {
  "ai.platform_daily_budget_micro_usd": { label: "Daily AI budget (USD)", scale: 1_000_000, min: 0, hint: "The most the platform may spend on AI per UTC day. New requests are refused once it is reached." },
  "ai.platform_monthly_budget_micro_usd": { label: "Monthly AI budget (USD)", scale: 1_000_000, min: 0, hint: "The most per UTC month. 0 turns the monthly ceiling off." },
  "ai.max_concurrent_ops_per_user": { label: "AI requests running at once, per user", scale: 1, min: 1, hint: "Stops one person flooding the AI service." },
  "ai.max_ops_per_minute_per_user": { label: "AI requests per minute, per user", scale: 1, min: 1, hint: "" },
  "billing.payment_fee_pct": { label: "Estimated payment fee (percent)", scale: 1, min: 0, hint: "Used only for margin estimates. Check your merchant agreement." },
  "billing.payment_fee_fixed_usd": { label: "Estimated fixed fee per payment (USD)", scale: 1, min: 0, hint: "Used only for margin estimates." },
  "billing.monthly_infrastructure_cost_usd": { label: "Hosting and infrastructure per month (USD)", scale: 1, min: 0, hint: "Your own figure for Vercel, Supabase and other services. Included in contribution estimates once set." },
  "billing.storage_budget_bytes": { label: "Storage budget (MB)", scale: 1_048_576, min: 0, hint: "Your plan's file storage limit. An alert is raised at 80 percent of uploaded PDFs." },
  "billing.admin_grant_max_credits": { label: "Largest promotional grant (credits)", scale: 1, min: 1, hint: "" },
  "billing.admin_grant_daily_max_credits": { label: "Promotional credits per administrator per day", scale: 1, min: 1, hint: "" },
  "billing.admin_sensitive_ops_per_hour": { label: "Account and credit changes per administrator per hour", scale: 1, min: 1, hint: "" },
  "billing.collab_resend_daily_limit": { label: "Emails per day (Resend plan)", scale: 1, min: 1, hint: "What your Resend plan allows per day (free plan: 100). All email the app sends stops for the day once it is reached; group email continues the next day." },
  "billing.collab_resend_monthly_limit": { label: "Emails per month (Resend plan)", scale: 1, min: 1, hint: "What your Resend plan allows per month (free plan: 3,000)." },
  "billing.broadcast_max_recipients": { label: "Most people one group email may go to", scale: 1, min: 1, hint: "" },
  "billing.lifecycle_daily_max": { label: "Automatic emails per day", scale: 1, min: 0, hint: "The most welcome, credit, plan and upgrade emails sent in one day, so they leave room in the daily allowance for support replies, invitations and group email. 0 pauses them all." },
  "billing.lead_target": { label: "Lead target (qualified prospects)", scale: 1, min: 1, hint: "The number of qualified, lawfully contactable prospects the lead engine aims for." },
  "billing.lead_outreach_daily_max": { label: "Outreach emails per day", scale: 1, min: 0, hint: "The most first emails and follow-ups together per UTC day. 0 pauses outreach." },
  "billing.lead_outreach_reserve": { label: "Emails kept for other mail", scale: 1, min: 0, hint: "Outreach always leaves this many of the day's allowance for sign-in, support and other mail." },
  "billing.lead_follow_up_days": { label: "Days before the follow-up", scale: 1, min: 1, hint: "From 1 to 60." },
  "billing.lead_drafts_per_run": { label: "Drafts per Claude run", scale: 1, min: 1, hint: "From 1 to 20." },
  "billing.lead_zerobounce_monthly_max": { label: "Mailbox checks per month", scale: 1, min: 0, hint: "The most ZeroBounce checks per UTC month, so checks never use more credits than you bought." },
  "billing.lead_cost_per_email_usd": { label: "Cost per outreach email (USD)", scale: 1, min: 0, decimals: 6, hint: "Used only for the lead results. 0 on Resend's free plan." },
  "billing.lead_cost_per_mailbox_check_usd": { label: "Cost per mailbox check (USD)", scale: 1, min: 0, decimals: 6, hint: "Your ZeroBounce price per check. Used only for the lead results." },
} as const;
export type EditableKey = keyof typeof EDITABLE;

/** Decimal places a setting keeps: 3 unless it says otherwise (prices per email or check need more). */
export const decimalsOf = (id: EditableKey): number => { const d = EDITABLE[id]; return "decimals" in d ? d.decimals : 3; };

