import { describe, expect, it } from "vitest";
import { campaignCost, costSummary, type CampaignResults } from "../results";

describe("costSummary", () => {
  const base = { drafts_written: 10, drafts_usd: "0.42", mailbox_checks: 0, check_price_usd: 0, emails_sent: 100, email_price_usd: 0 };

  it("adds Claude, checks and email costs and divides by sign-ups", () => {
    const s = costSummary({ ...base, mailbox_checks: 200, check_price_usd: "0.008", email_price_usd: "0.0004" }, 4);
    expect(s.drafts).toBeCloseTo(0.42);
    expect(s.checks).toBeCloseTo(1.6);
    expect(s.emails).toBeCloseTo(0.04);
    expect(s.total).toBeCloseTo(2.06);
    expect(s.perSignUp).toBeCloseTo(0.515);
  });

  it("leaves checks unpriced when there were checks but no price, and has no cost per sign-up without sign-ups", () => {
    const s = costSummary({ ...base, mailbox_checks: 50 }, 0);
    expect(s.checks).toBeNull();
    expect(s.total).toBeCloseTo(0.42);
    expect(s.perSignUp).toBeNull();
    expect(costSummary(base, 1).checks).toBe(0);
  });
});

describe("campaignCost", () => {
  it("counts drafts and emails only", () => {
    const r = { signed_up: 2, draft_cost_usd: "0.1", email_cost_usd: 0.02 } as CampaignResults;
    expect(campaignCost(r)).toEqual({ total: expect.closeTo(0.12), perSignUp: expect.closeTo(0.06) });
    expect(campaignCost({ ...r, signed_up: 0 }).perSignUp).toBeNull();
  });
});
