import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// What the billing page offers a subscriber whose plan renews automatically: an upgrade without cancelling, and a working cancel and resume.
vi.mock("../actions", () => ({ cancelRenewal: vi.fn(), resumeRenewal: vi.fn(), previewUpgrade: vi.fn(), upgradePlan: vi.fn(), startCheckout: vi.fn() }));
import { PurchasePanel } from "../purchase-panel";
import { planCards } from "@/lib/billing/plan-display";
import type { Catalog, PlanView } from "@/lib/billing/catalog";

const plan = (key: string, name: string, monthly: number | null, annual: number | null, credits: number, sort: number): PlanView => ({
  key, name, tagline: `${name} tagline`, isPaid: monthly !== null, monthlyCredits: credits, introCredits: monthly === null ? 150 : 0, maxProjects: 25, aiFeatures: [], bullets: [],
  prices: monthly === null ? [] : [{ currency: "USD", amount: monthly }], annualPrices: annual === null ? [] : [{ currency: "USD", amount: annual }], active: true,
  audience: key === "team" ? "team" : "individual", sort,
});
const catalog: Catalog = {
  plans: [plan("free", "Toprot Free", null, null, 0, 0), plan("pro", "Toprot Pro", 7.99, 79.9, 2000, 1), plan("advanced", "Toprot Advanced", 15.99, 159.9, 5000, 2)],
  packs: [{ key: "mini_500", name: "Mini", credits: 500, expiryDays: 365, prices: [{ currency: "USD", amount: 2.99 }] }], currencies: ["USD"], seatPrices: [],
};
const cards = planCards(catalog, { baseSeats: 3, seatCredits: 2000 });
const render = (over: Partial<Parameters<typeof PurchasePanel>[0]> = {}) => renderToStaticMarkup(createElement(PurchasePanel, {
  catalog, cards, ready: true, readyMessage: "", currentPlanKey: "pro", canRenewNow: false, nextRenewal: "1 Jan 2027", windowDays: 3, providerName: "Dodo Payments",
  autoRenews: true, processorNote: "", canCancel: true, managed: true, renewalCancelled: false, currentInterval: "month", isSubscriber: true, ...over,
}));
/** The markup of the plan card whose heading is `name`, up to the next card. */
const card = (html: string, name: string) => html.split("<h3").find((s) => s.includes(`>${name}</h3>`)) ?? "";
const button = (html: string, label: string) => html.match(new RegExp(`<button[^>]*>${label}</button>`))?.[0] ?? null;

describe("billing page plan cards", () => {
  it("lets a Pro subscriber whose plan renews automatically upgrade to Advanced without cancelling first", () => {
    const html = render();
    const up = button(html, "Upgrade to Advanced");
    expect(up).not.toBeNull();
    expect(up).not.toContain('disabled=""');
    expect(html).not.toContain("cancel the renewal of your current plan first");
    expect(card(html, "Toprot Advanced")).not.toMatch(/cancel the renewal/i);
    expect(html).toContain("you pay the difference for the rest of the current period");
  });
  it("offers Cancel renewal on the current plan, with no browser pop-up needed", () => {
    const html = render();
    const cancel = button(html, "Cancel renewal");
    expect(cancel).not.toBeNull();
    expect(cancel).not.toContain('disabled=""');
    expect(button(html, "Your current plan")).toContain('disabled=""');
  });
  it("keeps the subscriber's billing interval for an upgrade", () => {
    const html = render({ currentInterval: "year" });
    expect(html).toMatch(/aria-checked="true"[^>]*>Annual</);
    expect(html).toContain("159.90");
  });
  it("offers Resume renewal instead of a second subscription once the renewal is cancelled", () => {
    const html = render({ managed: false, canCancel: false, renewalCancelled: true, canRenewNow: true });
    expect(button(html, "Resume renewal")).not.toBeNull();
    expect(button(html, "Resubscribe")).toBeNull();
    expect(button(html, "Cancel renewal")).toBeNull();
    expect(html).toContain("this plan ends on 1 Jan 2027");
  });
  it("still keeps a downgrade for when the paid period ends", () => {
    const html = render({ currentPlanKey: "advanced" });
    expect(button(html, "Switch to Pro")).toContain('disabled=""');
    expect(html).toContain("You can subscribe to Pro once it ends on 1 Jan 2027");
  });
});

describe("billing page stays uncluttered", () => {
  it("keeps renewal and credit rules out of the plan cards, behind one hint", () => {
    const html = render();
    expect(card(html, "Toprot Pro")).not.toContain("Credits reset each month");
    expect(html).toContain("How plans and credits work");
    expect(html.indexOf("<details")).toBeLessThan(html.indexOf("Credits reset each month"));
  });
  it("puts the order credits are used in behind a hint under Extra AI credits", () => {
    const html = render();
    expect(html).toContain("Top-ups for when your plan credits run out.");
    expect(html).not.toContain("Prepaid top-ups");
  });
});
