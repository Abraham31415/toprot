// Ad campaign results: the figures worked out from the database report, kept here so they can be tested without a page.

export type AdCampaignRow = {
  source: string; campaign: string; medium: string | null;
  signups: number; paying_users: number; payments: number; paid: Record<string, number>;
  first_signup: string | null; last_signup: string | null; spend_usd: number | null; spend_updated_at: string | null;
};
export type AdCampaignReport = { tracking_since: string | null; campaigns: AdCampaignRow[]; no_source: number };

/** Spend divided by a count, or null when there is no spend or nothing to divide by. */
export function costPer(spendUsd: number | string | null | undefined, count: number | string | null | undefined): number | null {
  const s = spendUsd === null || spendUsd === undefined || spendUsd === "" ? null : Number(spendUsd);
  const n = Number(count ?? 0);
  return s === null || !Number.isFinite(s) || !n ? null : Math.round((s / n) * 100) / 100;
}

/** Totals over the campaigns that have a spend entered, so cost per paying user compares like with like. */
export function spendTotals(rows: AdCampaignRow[]) {
  const paid = rows.filter((r) => r.spend_usd !== null && r.spend_usd !== undefined);
  const spend = paid.reduce((a, r) => a + Number(r.spend_usd), 0);
  const signups = paid.reduce((a, r) => a + Number(r.signups), 0);
  const paying = paid.reduce((a, r) => a + Number(r.paying_users), 0);
  const usd = paid.reduce((a, r) => a + Number(r.paid?.USD ?? 0), 0);
  return { campaigns: paid.length, spend: Math.round(spend * 100) / 100, signups, paying, paidUsd: Math.round(usd * 100) / 100, perSignup: costPer(spend, signups), perPaying: costPer(spend, paying) };
}

/** A label as typed for a Google Ads final URL suffix: lower case, letters, digits and - _ . only. */
export const tagLabel = (s: string): string => s.trim().toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9_.-]/g, "").slice(0, 60);

/** The final URL suffix to paste into Google Ads for a campaign name. */
export const googleSuffix = (campaign: string): string => `utm_source=google&utm_medium=cpc&utm_campaign=${tagLabel(campaign) || "campaign-name"}`;

/** Parses the spend typed in the form: blank clears it, otherwise US dollars with up to two decimals. */
export function parseSpend(raw: unknown): { value: number | null } | { error: string } {
  const t = String(raw ?? "").trim().replace(/^\$/, "").replace(/,/g, "");
  if (!t) return { value: null };
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(t)) return { error: "Enter the spend in US dollars, for example 50 or 49.80." };
  const v = Number(t);
  return v > 1_000_000 ? { error: "That value is outside the allowed range." } : { value: v };
}
