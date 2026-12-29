import { describe, expect, it } from "vitest";
import { costPer, googleSuffix, parseSpend, spendTotals, tagLabel, type AdCampaignRow } from "../ad-campaigns";

const row = (o: Partial<AdCampaignRow>): AdCampaignRow => ({ source: "google", campaign: "x", medium: "cpc", signups: 0, paying_users: 0, payments: 0, paid: {}, first_signup: null, last_signup: null, spend_usd: null, spend_updated_at: null, ...o });

describe("ad campaign figures", () => {
  it("divides spend only when there is a spend and something to divide by", () => {
    expect(costPer(50, 4)).toBe(12.5);
    expect(costPer("50.00", 3)).toBe(16.67);
    expect(costPer(50, 0)).toBeNull();
    expect(costPer(null, 4)).toBeNull();
  });
  it("totals only the campaigns with a spend, so unpaid traffic does not make ads look cheaper", () => {
    const t = spendTotals([row({ spend_usd: 30, signups: 6, paying_users: 1, paid: { USD: 10 } }), row({ spend_usd: 20, signups: 4, paying_users: 1, paid: { USD: 10, UGX: 5000 } }), row({ source: "linkedin.com", signups: 50, paying_users: 9 })]);
    expect(t).toEqual({ campaigns: 2, spend: 50, signups: 10, paying: 2, paidUsd: 20, perSignup: 5, perPaying: 25 });
  });
  it("builds a Google Ads final URL suffix with a plain campaign label", () => {
    expect(tagLabel("  East Africa Test! ")).toBe("east-africa-test");
    expect(googleSuffix("East Africa Test")).toBe("utm_source=google&utm_medium=cpc&utm_campaign=east-africa-test");
    expect(googleSuffix("")).toMatch(/utm_campaign=campaign-name$/);
  });
  it("reads a typed spend in US dollars, and a blank clears it", () => {
    expect(parseSpend("$1,049.50")).toEqual({ value: 1049.5 });
    expect(parseSpend(" ")).toEqual({ value: null });
    expect(parseSpend("12.345")).toHaveProperty("error");
    expect(parseSpend("abc")).toHaveProperty("error");
  });
});
