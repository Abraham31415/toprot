/* eslint-disable @typescript-eslint/no-explicit-any -- the fake database client is untyped on purpose */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The billing page's server actions for automatic renewal and in-place upgrades, with the database and Dodo's API replaced by fakes.

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "user-1", email: "a@b.org" } } }) } }),
}));

type Call = { fn: string; args: Record<string, unknown> };
let rpcCalls: Call[] = [];
let rpcData: Record<string, unknown> = {};
let updates: { table: string; values: Record<string, unknown>; filters: Record<string, unknown> }[] = [];
// Test-key payments are marked is_test (lib/billing/test-mark.ts); those marks are kept apart so the checks below see the other writes.
let testMarks: Record<string, unknown>[] = [];
let subRow: Record<string, unknown> | null = null;
const ORDER_META = { plan_change: true, from_plan: "pro", provider_subscription_id: "sub_1" };

function read(table: string, f: Record<string, unknown>): unknown {
  if (table === "ai_subscriptions") return subRow;
  if (table === "plans") return { name: "Toprot Advanced" };
  if (table === "billing_provider_products") return "product_id" in f ? null : f.product_key === "advanced" ? { product_id: f.kind === "plan_annual" ? "pdt_adv_year" : "pdt_adv" } : null;
  if (table === "payments") return "meta->>provider_payment_id" in f ? null : { kind: "subscription", product_key: "advanced", billing_interval: "month", meta: ORDER_META };
  return null;
}
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown> = {}) => { rpcCalls.push({ fn, args }); return { data: rpcData[fn] ?? { ok: true }, error: null }; },
    from: (table: string) => {
      const filters: Record<string, unknown> = {};
      let values: Record<string, unknown> | null = null;
      const q: any = {
        select: () => q,
        eq: (c: string, v: unknown) => { filters[c] = v; return q; },
        update: (v: Record<string, unknown>) => { values = v; return q; },
        maybeSingle: async () => ({ data: read(table, filters), error: null }),
        then: (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => {
          if (values && "is_test" in values) testMarks.push({ ...filters });
          else if (values) updates.push({ table, values, filters: { ...filters } });
          return Promise.resolve({ data: null, error: null }).then(ok, bad);
        },
      };
      return q;
    },
  }),
}));

// Dodo, by method and path. Each handler returns [status, body].
type Handler = (body: any) => [number, unknown];
let dodo: Record<string, Handler> = {};
let dodoCalls: { key: string; body: any }[] = [];
const subscription = (over: Record<string, unknown> = {}) => ({ subscription_id: "sub_1", status: "active", product_id: "pdt_pro", cancel_at_next_billing_date: false, next_billing_date: "2027-01-01T00:00:00Z", ...over });

beforeEach(() => {
  rpcCalls = []; updates = []; dodoCalls = []; testMarks = [];
  rpcData = {};
  subRow = { provider: "dodo", provider_subscription_id: "sub_1", status: "active", current_period_end: new Date(Date.now() + 15 * 86400_000).toISOString(), cancel_at_period_end: false, billing_interval: "month" };
  dodo = {};
  process.env.DODO_PAYMENTS_API_KEY = "dodo_test_abc123";
  process.env.DODO_PAYMENTS_WEBHOOK_SECRET = "whsec_" + Buffer.from("a-test-webhook-secret-value-0123456789").toString("base64");
  vi.stubGlobal("fetch", vi.fn(async (u: string, init: RequestInit = {}) => {
    const key = `${init.method ?? "GET"} ${String(u).replace("https://test.dodopayments.com", "")}`;
    const body = init.body ? JSON.parse(String(init.body)) : null;
    dodoCalls.push({ key, body });
    const h = dodo[key];
    if (!h) return new Response(JSON.stringify({ message: `no fake for ${key}` }), { status: 404 });
    const [status, out] = h(body);
    return new Response(JSON.stringify(out), { status, headers: { "content-type": "application/json" } });
  }));
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); delete process.env.DODO_PAYMENTS_API_KEY; delete process.env.DODO_PAYMENTS_WEBHOOK_SECRET; });

const actions = () => import("../actions");

describe("cancelRenewal", () => {
  it("asks Dodo to stop renewing at the end of the period (not to cancel now) and records it", async () => {
    dodo["PATCH /subscriptions/sub_1"] = () => [200, subscription({ cancel_at_next_billing_date: true })];
    expect(await (await actions()).cancelRenewal()).toEqual({});
    expect(dodoCalls).toEqual([{ key: "PATCH /subscriptions/sub_1", body: { cancel_at_next_billing_date: true, cancel_reason: "cancelled_by_customer" } }]);
    expect(rpcCalls).toEqual([{ fn: "billing_mark_subscription_cancel", args: { p_provider: "dodo", p_provider_subscription_id: "sub_1", p_cancel: true } }]);
  });
  it("reports a refusal, logs it, and records nothing when the subscription still renews", async () => {
    dodo["PATCH /subscriptions/sub_1"] = () => [422, { message: "Invalid request" }];
    dodo["GET /subscriptions/sub_1"] = () => [200, subscription()];
    expect((await (await actions()).cancelRenewal()).error).toMatch(/Could not cancel the renewal/);
    expect(rpcCalls).toHaveLength(0);
    expect(String(vi.mocked(console.error).mock.calls[0]?.[0])).toContain("dodo_cancel_error");
  });
  it("treats a subscription already stopped at Dodo as cancelled, and says when Dodo is unreachable", async () => {
    dodo["PATCH /subscriptions/sub_1"] = () => [422, { message: "Subscription is cancelled" }];
    dodo["GET /subscriptions/sub_1"] = () => [200, subscription({ status: "cancelled" })];
    expect(await (await actions()).cancelRenewal()).toEqual({});
    expect(rpcCalls[0].args.p_cancel).toBe(true);

    rpcCalls = [];
    dodo["PATCH /subscriptions/sub_1"] = () => [503, {}];
    dodo["GET /subscriptions/sub_1"] = () => [503, {}];
    expect((await (await actions()).cancelRenewal()).error).toMatch(/not responding/);
    expect(rpcCalls).toHaveLength(0);
  });
  it("says the provider has no record of a subscription it answers 404 for (a test subscription seen with live keys), without retrying", async () => {
    dodo["PATCH /subscriptions/sub_1"] = () => [404, { message: "Subscription not found" }];
    const r = await (await actions()).cancelRenewal();
    expect(r.error).toMatch(/no record of this subscription/);
    expect(r.error).not.toMatch(/try again/i);
    expect(dodoCalls.map((c) => c.key)).toEqual(["PATCH /subscriptions/sub_1"]);
    expect(rpcCalls).toHaveLength(0);
  });
  it("refuses when the person has no subscription Dodo renews", async () => {
    subRow = { provider: "dodo", provider_subscription_id: null, status: "active" };
    expect((await (await actions()).cancelRenewal()).error).toMatch(/do not have a subscription that renews automatically/);
    expect(dodoCalls).toHaveLength(0);
  });
});

describe("resumeRenewal", () => {
  it("turns the renewal back on while the subscription is still running", async () => {
    subRow = { ...subRow, cancel_at_period_end: true };
    dodo["GET /subscriptions/sub_1"] = () => [200, subscription({ cancel_at_next_billing_date: true })];
    dodo["PATCH /subscriptions/sub_1"] = () => [200, subscription()];
    expect(await (await actions()).resumeRenewal()).toEqual({});
    expect(dodoCalls[1]).toEqual({ key: "PATCH /subscriptions/sub_1", body: { cancel_at_next_billing_date: false } });
    expect(rpcCalls[0].args.p_cancel).toBe(false);
  });
  it("cannot resume a subscription Dodo has closed, or a plan that has ended", async () => {
    subRow = { ...subRow, cancel_at_period_end: true };
    dodo["GET /subscriptions/sub_1"] = () => [200, subscription({ status: "cancelled" })];
    expect((await (await actions()).resumeRenewal()).error).toMatch(/cannot be resumed/);
    expect(dodoCalls.map((c) => c.key)).toEqual(["GET /subscriptions/sub_1"]);
    subRow = { ...subRow, current_period_end: new Date(Date.now() - 1000).toISOString() };
    expect((await (await actions()).resumeRenewal()).error).toMatch(/already ended/);
  });
  it("says the provider has no record of a subscription it answers 404 for", async () => {
    subRow = { ...subRow, cancel_at_period_end: true };
    dodo["GET /subscriptions/sub_1"] = () => [404, { message: "Subscription not found" }];
    expect((await (await actions()).resumeRenewal()).error).toMatch(/no record of this subscription, so its renewal cannot be resumed/);
    expect(rpcCalls).toHaveLength(0);
  });
});

describe("startCheckout at Flutterwave", () => {
  it("writes the product's name as ToProt on the payment page, though the plan's row says Toprot", async () => {
    delete process.env.DODO_PAYMENTS_API_KEY;
    vi.stubEnv("FLW_SECRET_KEY", "FLWSECK_TEST-abc");
    vi.stubEnv("FLW_WEBHOOK_HASH", "hash");
    rpcData.billing_create_payment = { ok: true, amount: 15.99 };
    const url = "https://checkout.flutterwave.com/v3/hosted/pay/x";
    dodo["POST https://api.flutterwave.com/v3/payments"] = () => [200, { status: "success", data: { link: url } }];
    const { startCheckout } = await actions();
    expect(await startCheckout("subscription", "advanced", "USD")).toEqual({ url });
    expect(await startCheckout("pack", "mini_500", "USD")).toEqual({ url });
    expect(dodoCalls.map((c) => c.body.customizations)).toEqual([
      { title: "ToProt Advanced", description: "ToProt Advanced, one month" },
      { title: "ToProt", description: "ToProt AI credits" },
    ]);
  });
});

describe("previewUpgrade", () => {
  const quote = { ok: true, from_plan: "pro", to_plan: "advanced", interval: "month", estimate: 4, currency: "USD", new_price: 15.99, renews_on: "2027-01-01T00:00:00Z" };
  it("shows Dodo's own figure for the charge, from a preview that changes nothing", async () => {
    rpcData.billing_plan_change_quote = quote;
    dodo["POST /subscriptions/sub_1/change-plan/preview"] = () => [200, { immediate_charge: { summary: { total_amount: 433, tax: 21, currency: "USD" } } }];
    const r = await (await actions()).previewUpgrade("advanced");
    expect(r.quote).toMatchObject({ planKey: "advanced", planName: "ToProt Advanced", charge: 4.33, tax: 0.21, exact: true, newPrice: 15.99, interval: "month" });
    expect(dodoCalls.map((c) => c.key)).toEqual(["POST /subscriptions/sub_1/change-plan/preview"]);
    expect(dodoCalls[0].body).toMatchObject({ product_id: "pdt_adv", proration_billing_mode: "prorated_immediately_keep_cycle" });
  });
  it("falls back to our estimate when the preview is unavailable or implausible", async () => {
    rpcData.billing_plan_change_quote = quote;
    dodo["POST /subscriptions/sub_1/change-plan/preview"] = () => [500, {}];
    expect((await (await actions()).previewUpgrade("advanced")).quote).toMatchObject({ charge: 4, exact: false, tax: null });
    dodo["POST /subscriptions/sub_1/change-plan/preview"] = () => [200, { immediate_charge: { summary: { total_amount: 433000, currency: "USD" } } }];
    expect((await (await actions()).previewUpgrade("advanced")).quote).toMatchObject({ charge: 4, exact: false });
  });
  it("explains why an upgrade is not possible", async () => {
    rpcData.billing_plan_change_quote = { ok: false, code: "renewal_cancelled" };
    expect((await (await actions()).previewUpgrade("advanced")).error).toMatch(/Resume the renewal first/);
    expect((await (await actions()).previewUpgrade("../x")).error).toBeTruthy();
    expect(dodoCalls).toHaveLength(0);
  });
});

describe("upgradePlan", () => {
  const started = { ok: true, tx_ref: "set-by-test", from_plan: "pro", interval: "month", estimate: 4 };
  const charge = (status: string) => ({ payment_id: "pay_up", status, total_amount: 433, tax: 21, currency: "USD", metadata: {}, subscription_id: "sub_1", product_cart: null, payment_method: "card", charge_type: "plan_change" });

  it("writes the order, asks Dodo for the change with our reference, and applies it once the charge is verified", async () => {
    rpcData.billing_start_plan_change = started;
    rpcData.billing_fulfill_payment = { ok: true, status: "succeeded", kind: "subscription", plan_change: true };
    dodo["POST /subscriptions/sub_1/change-plan"] = () => [200, { payment_id: "pay_up" }];
    dodo["GET /payments/pay_up"] = () => [200, { ...charge("succeeded"), metadata: { toprot_tx_ref: dodoCalls[0].body.metadata.toprot_tx_ref } }];
    dodo["GET /subscriptions/sub_1"] = () => [200, subscription({ product_id: "pdt_adv" })];

    expect(await (await actions()).upgradePlan("advanced")).toEqual({ status: "upgraded" });
    const start = rpcCalls.find((c) => c.fn === "billing_start_plan_change")!;
    expect(start.args).toMatchObject({ p_user: "user-1", p_product: "advanced", p_provider: "dodo" });
    const txRef = start.args.p_tx_ref as string;
    expect(txRef).toMatch(/^toprot-[0-9a-f-]{36}$/);
    // The order exists before Dodo is asked to charge anything.
    expect(rpcCalls.map((c) => c.fn)).toEqual(["billing_start_plan_change", "billing_fulfill_payment"]);
    expect(dodoCalls[0]).toEqual({ key: "POST /subscriptions/sub_1/change-plan", body: {
      product_id: "pdt_adv", quantity: 1, proration_billing_mode: "prorated_immediately_keep_cycle", effective_at: "immediately",
      on_payment_failure: "prevent_change", metadata: { toprot_tx_ref: txRef, toprot_kind: "plan_change", toprot_product: "advanced" },
    } });
    expect(updates.find((u) => u.table === "payments")?.values.meta).toMatchObject({ provider_payment_id: "pay_up" });
    // Dodo test keys: the order is marked as a test payment so admin revenue leaves it out.
    expect(testMarks).toContainEqual({ tx_ref: txRef });
    expect(rpcCalls[1].args).toMatchObject({ p_tx_ref: txRef, p_provider_txn: "pay_up", p_provider_status: "successful", p_amount: 4.12 });
  });

  it("reports the upgrade as being confirmed while Dodo is still processing the charge, granting nothing yet", async () => {
    rpcData.billing_start_plan_change = started;
    dodo["POST /subscriptions/sub_1/change-plan"] = () => [200, { payment_id: "pay_up" }];
    dodo["GET /payments/pay_up"] = () => [200, charge("processing")];
    expect(await (await actions()).upgradePlan("advanced")).toEqual({ status: "processing" });
    expect(rpcCalls.map((c) => c.fn)).toEqual(["billing_start_plan_change"]);
  });

  it("closes the order when Dodo refuses the change, but keeps it open when Dodo does not answer", async () => {
    rpcData.billing_start_plan_change = started;
    dodo["POST /subscriptions/sub_1/change-plan"] = () => [409, { message: "PlanChangePaymentInProgress" }];
    expect((await (await actions()).upgradePlan("advanced")).error).toMatch(/already being processed/);
    expect(updates).toEqual([expect.objectContaining({ table: "payments", values: { status: "failed", failure_reason: "plan_change_refused" } })]);

    updates = [];
    dodo["POST /subscriptions/sub_1/change-plan"] = () => [404, { message: "Subscription not found" }];
    expect((await (await actions()).upgradePlan("advanced")).error).toMatch(/no record of this subscription, so it cannot be upgraded/);
    expect(updates).toEqual([expect.objectContaining({ table: "payments", values: { status: "failed", failure_reason: "plan_change_refused" } })]);

    updates = [];
    dodo["POST /subscriptions/sub_1/change-plan"] = () => [503, {}];
    expect((await (await actions()).upgradePlan("advanced")).error).toMatch(/did not answer in time/);
    expect(updates).toHaveLength(0);
  });

  it("does not ask Dodo for anything when the database refuses the upgrade", async () => {
    rpcData.billing_start_plan_change = { ok: false, code: "downgrade_at_period_end", available_from: "2027-01-01T00:00:00Z" };
    expect((await (await actions()).upgradePlan("advanced")).error).toMatch(/smaller plan/);
    expect(dodoCalls).toHaveLength(0);
  });
});
