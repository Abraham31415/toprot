import { describe, expect, it } from "vitest";
import { confirmationMatches, deletionBlockers, renewsAutomatically, signedInRecently, type DeletionFacts } from "../deletion";

const NOW = new Date("2026-12-08T12:00:00Z");
const sub = (over: Partial<NonNullable<DeletionFacts["subscription"]>> = {}) => ({
  status: "active", current_period_end: "2026-12-30T00:00:00Z", cancel_at_period_end: false, provider_subscription_id: "sub_1", ...over,
});
const facts = (over: Partial<DeletionFacts> = {}): DeletionFacts => ({ subscription: null, ownedTeams: [], isAdmin: false, inAdminAudit: false, ...over });

describe("renewsAutomatically", () => {
  it("is true only for a live subscription that will be charged again", () => {
    expect(renewsAutomatically(sub(), NOW)).toBe(true);
    expect(renewsAutomatically(sub({ cancel_at_period_end: true }), NOW)).toBe(false);
    expect(renewsAutomatically(sub({ status: "canceled" }), NOW)).toBe(false);
    expect(renewsAutomatically(sub({ current_period_end: "2026-12-01T00:00:00Z" }), NOW)).toBe(false);
    expect(renewsAutomatically(sub({ provider_subscription_id: null }), NOW)).toBe(false);
    expect(renewsAutomatically(null, NOW)).toBe(false);
  });
});

describe("deletionBlockers", () => {
  it("lets an ordinary account go", () => {
    expect(deletionBlockers(facts(), NOW)).toEqual([]);
    expect(deletionBlockers(facts({ subscription: sub({ cancel_at_period_end: true }) }), NOW)).toEqual([]);
  });

  it("names each thing that must be dealt with first", () => {
    const b = deletionBlockers(facts({ subscription: sub(), ownedTeams: ["Lab A", "Lab B"], isAdmin: true }), NOW);
    expect(b).toHaveLength(3);
    expect(b[0]).toMatch(/administrator/);
    expect(b[1]).toMatch(/Billing page/);
    expect(b[2]).toMatch(/“Lab A”, “Lab B”/);
    expect(deletionBlockers(facts({ inAdminAudit: true }), NOW)[0]).toMatch(/administrator/);
  });
});

describe("signedInRecently", () => {
  it("accepts a sign-in within the last half hour only", () => {
    expect(signedInRecently("2026-12-08T11:45:00Z", NOW)).toBe(true);
    expect(signedInRecently("2026-12-08T11:00:00Z", NOW)).toBe(false);
    expect(signedInRecently(null, NOW)).toBe(false);
    expect(signedInRecently("not a date", NOW)).toBe(false);
  });
});

describe("confirmationMatches", () => {
  it("compares with the account email, ignoring case and outer spaces", () => {
    expect(confirmationMatches(" Ada@Example.org ", "ada@example.org")).toBe(true);
    expect(confirmationMatches("ada@example.com", "ada@example.org")).toBe(false);
    expect(confirmationMatches("", "")).toBe(false);
    expect(confirmationMatches(undefined, "ada@example.org")).toBe(false);
  });
});
