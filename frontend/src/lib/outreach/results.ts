// Shapes returned by admin_lead_results and admin_outreach_campaign_results, and the cost arithmetic the results page shows.

export type Progress = { signed_up: number; active: number; with_project: number; paid: number };

export type CampaignResults = Progress & {
  emailed: number; emails_sent: number; delivered: number; replied: number; unsubscribed: number; bounced: number; complained: number;
  by_address: number; by_link: number; draft_cost_usd: number | string; email_cost_usd: number | string;
};

export type Costs = { drafts_written: number; drafts_usd: number | string; mailbox_checks: number; check_price_usd: number | string; emails_sent: number; email_price_usd: number | string };

export type LeadResults = {
  target: number; qualified: number; eligible: number; emailed: number; replied: number; unsubscribed: number; bounced: number; complained: number;
  people: Progress; costs: Costs;
  campaigns: { id: string; name: string; slug: string; status: string; started_at: string | null; results: CampaignResults }[];
};

export type CostSummary = {
  drafts: number;
  /** null when no mailbox check price has been entered, so the checks cannot be priced. */
  checks: number | null;
  emails: number;
  total: number;
  /** Total divided by sign-ups, or null with no sign-ups yet. */
  perSignUp: number | null;
};

const n = (v: number | string | null | undefined) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };

export function costSummary(c: Costs, signedUp: number): CostSummary {
  const drafts = n(c.drafts_usd);
  const checkPrice = n(c.check_price_usd);
  const checks = checkPrice > 0 ? n(c.mailbox_checks) * checkPrice : c.mailbox_checks > 0 ? null : 0;
  const emails = n(c.emails_sent) * n(c.email_price_usd);
  const total = drafts + emails + (checks ?? 0);
  return { drafts, checks, emails, total, perSignUp: signedUp > 0 ? total / signedUp : null };
}

/** Cost of one campaign: its drafts and emails. Mailbox checks are counted only in the overall total. */
export function campaignCost(r: CampaignResults): { total: number; perSignUp: number | null } {
  const total = n(r.draft_cost_usd) + n(r.email_cost_usd);
  return { total, perSignUp: r.signed_up > 0 ? total / r.signed_up : null };
}
