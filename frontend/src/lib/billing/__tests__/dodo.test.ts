import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { addonQuantity, cancelAtPeriodEnd, changePlan, createCheckout, DodoError, dodoCheckoutReady, getPayment, getSubscription, loadDodoConfig, newDodoTxRef, previewChangePlan, resumeRenewal, setSubscriptionAddons, verifyDodoWebhook, type DodoConfig } from "../dodo";
import { activeProvider, providerInfo, providerReady } from "../provider";
import { fulfilDodoPayment, syncDodoSubscription } from "../dodo-fulfil";

const SECRET = "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw";
const CFG: DodoConfig = { apiKey: "dodo_test_abc123", webhookSecret: SECRET, baseUrl: "https://test.dodopayments.com", mode: "test", liveEnabled: false };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const fetchOf = (...responses: (Response | Error)[]) => {
  const calls: { url: string; init: RequestInit }[] = [];
  const f = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const r = responses[Math.min(calls.length - 1, responses.length - 1)];
    if (r instanceof Error) throw r;
    return r.clone();
  }) as unknown as typeof fetch;
  return { f, calls };
};
const sign = (id: string, ts: string, body: string, secret = SECRET) => `v1,${createHmac("sha256", Buffer.from(secret.slice(6), "base64")).update(`${id}.${ts}.${body}`).digest("base64")}`;

describe("configuration and provider selection", () => {
  it("is off without a key, and detects test and live keys with the matching base URL", () => {
    expect(loadDodoConfig({})).toBeNull();
    expect(loadDodoConfig({ DODO_PAYMENTS_API_KEY: "dodo_test_x" })).toMatchObject({ mode: "test", baseUrl: "https://test.dodopayments.com" });
    expect(loadDodoConfig({ DODO_PAYMENTS_API_KEY: "dodo_live_x" })).toMatchObject({ mode: "live", baseUrl: "https://live.dodopayments.com" });
  });
  it("refuses live payments unless explicitly enabled, and needs the webhook secret", () => {
    expect(dodoCheckoutReady(null)).toMatchObject({ ok: false });
    expect(dodoCheckoutReady({ ...CFG, webhookSecret: null })).toMatchObject({ ok: false });
    expect(dodoCheckoutReady({ ...CFG, mode: "live" })).toMatchObject({ ok: false, message: "Payments are not open yet." });
    expect(dodoCheckoutReady({ ...CFG, mode: "live", liveEnabled: true })).toEqual({ ok: true });
    expect(dodoCheckoutReady(CFG)).toEqual({ ok: true });
  });
  it("makes unique unpredictable references", () => {
    expect(newDodoTxRef()).toMatch(/^toprot-[0-9a-f-]{36}$/);
    expect(newDodoTxRef()).not.toBe(newDodoTxRef());
  });
  it("prefers Dodo when its key is set, and reports readiness honestly", () => {
    expect(activeProvider({})).toBeNull();
    expect(activeProvider({ FLW_SECRET_KEY: "x" })).toBe("flutterwave");
    expect(activeProvider({ FLW_SECRET_KEY: "x", DODO_PAYMENTS_API_KEY: "dodo_test_x" })).toBe("dodo");
    expect(providerReady({})).toEqual({ ok: false, message: "Payments are not switched on yet." });
    expect(providerReady({ DODO_PAYMENTS_API_KEY: "dodo_test_x" })).toMatchObject({ ok: false });
    expect(providerReady({ DODO_PAYMENTS_API_KEY: "dodo_test_x", DODO_PAYMENTS_WEBHOOK_SECRET: SECRET })).toEqual({ ok: true, provider: "dodo" });
    expect(providerInfo({ DODO_PAYMENTS_API_KEY: "dodo_test_x" })).toMatchObject({ name: "Dodo Payments", currencies: ["USD"], autoRenews: true });
    expect(providerInfo({})).toMatchObject({ id: "dodo" });
  });
});

describe("createCheckout", () => {
  const input = { productId: "pdt_abc", returnUrl: "https://www.toprot.org/billing/return?tx_ref=toprot-x", email: "a@b.org", metadata: { toprot_tx_ref: "toprot-x" } };
  it("posts the order with our key, locks USD, and returns the hosted link", async () => {
    const { f, calls } = fetchOf(json({ session_id: "cks_1", checkout_url: "https://test.checkout.dodopayments.com/session/cks_1" }));
    const r = await createCheckout(CFG, input, f);
    expect(r).toEqual({ link: "https://test.checkout.dodopayments.com/session/cks_1", sessionId: "cks_1" });
    expect(calls[0].url).toBe("https://test.dodopayments.com/checkouts");
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe("Bearer dodo_test_abc123");
    const body = JSON.parse(String(calls[0].init.body));
    expect(body).toMatchObject({ product_cart: [{ product_id: "pdt_abc", quantity: 1 }], customer: { email: "a@b.org" }, return_url: input.returnUrl, billing_currency: "USD", metadata: { toprot_tx_ref: "toprot-x" } });
    expect(JSON.stringify(body)).not.toContain("dodo_test_abc123");
  });
  it("puts add-ons on the product's cart item, leaving out zero quantities, and adds no other cart items", async () => {
    const { f, calls } = fetchOf(json({ session_id: "cks_1", checkout_url: "https://checkout.dodopayments.com/session/cks_1" }));
    await createCheckout(CFG, { ...input, addons: [{ addonId: "adn_seat", quantity: 2 }, { addonId: "adn_none", quantity: 0 }] }, f);
    expect(JSON.parse(String(calls[0].init.body)).product_cart).toEqual([{ product_id: "pdt_abc", quantity: 1, addons: [{ addon_id: "adn_seat", quantity: 2 }] }]);
    const b = fetchOf(json({ session_id: "cks_1", checkout_url: "https://checkout.dodopayments.com/session/cks_1" }));
    await createCheckout(CFG, { ...input, addons: [{ addonId: "adn_seat", quantity: 0 }] }, b.f);
    expect(JSON.parse(String(b.calls[0].init.body)).product_cart).toEqual([{ product_id: "pdt_abc", quantity: 1 }]);
  });
  it("never sends a customer anywhere except Dodo's own checkout", async () => {
    for (const link of ["https://evil.example/pay", "http://checkout.dodopayments.com/x", "https://dodopayments.com.evil.example/x", "javascript:alert(1)"]) {
      await expect(createCheckout(CFG, input, fetchOf(json({ session_id: "s", checkout_url: link })).f), link).rejects.toThrow(DodoError);
    }
  });
  it("classifies failures as retryable or final", async () => {
    await expect(createCheckout(CFG, input, fetchOf(json({ message: "x" }, 503)).f)).rejects.toMatchObject({ retryable: true });
    await expect(createCheckout(CFG, input, fetchOf(json({}, 429)).f)).rejects.toMatchObject({ retryable: true });
    await expect(createCheckout(CFG, input, fetchOf(new Error("ECONNRESET")).f)).rejects.toMatchObject({ retryable: true });
    await expect(createCheckout(CFG, input, fetchOf(json({ message: "Invalid product" }, 422)).f)).rejects.toMatchObject({ retryable: false, message: "Invalid product" });
    await expect(createCheckout(CFG, input, fetchOf(json({ nope: 1 })).f)).rejects.toMatchObject({ retryable: false });
  });
});

describe("getPayment", () => {
  const body = (over: Record<string, unknown> = {}) => ({ payment_id: "pay_123", status: "succeeded", total_amount: 879, tax: 80, currency: "USD", metadata: { toprot_tx_ref: "toprot-x" }, subscription_id: null, product_cart: [{ product_id: "pdt_abc", quantity: 1 }], payment_method: "card", ...over });
  it("reads the payment and works out the amount before tax in major units", async () => {
    const { f, calls } = fetchOf(json(body()));
    const p = await getPayment(CFG, "pay_123", f);
    expect(p).toEqual({ paymentId: "pay_123", status: "succeeded", preTaxAmount: 7.99, currency: "USD", metadata: { toprot_tx_ref: "toprot-x" }, subscriptionId: null, productIds: ["pdt_abc"], method: "card", chargeType: null });
    expect(calls[0].url).toBe("https://test.dodopayments.com/payments/pay_123");
    expect(calls[0].init.method).toBe("GET");
  });
  it("reads what the charge is for", async () => {
    expect((await getPayment(CFG, "pay_1", fetchOf(json(body({ charge_type: "plan_change" }))).f)).chargeType).toBe("plan_change");
    expect((await getPayment(CFG, "pay_1", fetchOf(json(body({ charge_type: "Renewal" }))).f)).chargeType).toBe("renewal");
  });
  it("treats a missing tax as zero and handles zero-decimal currencies", async () => {
    expect((await getPayment(CFG, "pay_1", fetchOf(json(body({ tax: null, total_amount: 799 }))).f)).preTaxAmount).toBe(7.99);
    expect((await getPayment(CFG, "pay_1", fetchOf(json(body({ tax: 0, total_amount: 29000, currency: "UGX" }))).f)).preTaxAmount).toBe(29000);
  });
  it("lists only products actually in the cart", async () => {
    const p = await getPayment(CFG, "pay_1", fetchOf(json(body({ product_cart: [{ product_id: "a", quantity: 0 }, { product_id: "b", quantity: 2 }] }))).f);
    expect(p.productIds).toEqual(["b"]);
  });
  it("rejects ids that could change the request path and malformed responses", async () => {
    for (const id of ["../subscriptions", "pay/1", "pay 1", "", "x".repeat(200)]) await expect(getPayment(CFG, id, fetchOf(json(body())).f), id).rejects.toThrow(DodoError);
    await expect(getPayment(CFG, "pay_1", fetchOf(json({ payment_id: "x" })).f)).rejects.toThrow(DodoError);
  });
});

describe("subscriptions", () => {
  const sub = (over: Record<string, unknown> = {}) => ({ subscription_id: "sub_1", status: "active", product_id: "pdt_pro", cancel_at_next_billing_date: false, next_billing_date: "2026-12-01T00:00:00Z", ...over });
  it("reads a subscription", async () => {
    const { f, calls } = fetchOf(json(sub()));
    expect(await getSubscription(CFG, "sub_1", f)).toEqual({ subscriptionId: "sub_1", status: "active", productId: "pdt_pro", cancelAtPeriodEnd: false, nextBillingDate: "2026-12-01T00:00:00Z", addons: [] });
    expect(calls[0].url).toBe("https://test.dodopayments.com/subscriptions/sub_1");
  });
  it("reads the subscription's add-ons and counts the units of one add-on", async () => {
    const s = await getSubscription(CFG, "sub_1", fetchOf(json(sub({ addons: [{ addon_id: "adn_seat", quantity: 2 }, { addon_id: "adn_x", quantity: 1 }] }))).f);
    expect(s.addons).toEqual([{ addonId: "adn_seat", quantity: 2 }, { addonId: "adn_x", quantity: 1 }]);
    expect(addonQuantity(s, "adn_seat")).toBe(2);
    expect(addonQuantity(s, "adn_other")).toBe(0);
  });
  it("sets add-on quantities through change-plan without charging and without moving the billing date", async () => {
    const { f, calls } = fetchOf(json({}));
    await setSubscriptionAddons(CFG, "sub_1", { productId: "pdt_team", addons: [{ addonId: "adn_seat", quantity: 4 }, { addonId: "adn_gone", quantity: 0 }] }, f);
    expect(calls[0].url).toBe("https://test.dodopayments.com/subscriptions/sub_1/change-plan");
    expect(calls[0].init.method).toBe("POST");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ product_id: "pdt_team", quantity: 1, proration_billing_mode: "do_not_bill", effective_at: "immediately", addons: [{ addon_id: "adn_seat", quantity: 4 }] });
    await expect(setSubscriptionAddons(CFG, "../x", { productId: "p", addons: [] }, f)).rejects.toThrow(DodoError);
    await expect(setSubscriptionAddons(CFG, "sub_1", { productId: "p", addons: [] }, fetchOf(json({ message: "bad" }, 422)).f)).rejects.toMatchObject({ retryable: false });
  });
  it("cancels at the end of the period, not immediately: it never sends status cancelled", async () => {
    const { f, calls } = fetchOf(json(sub({ cancel_at_next_billing_date: true })));
    const r = await cancelAtPeriodEnd(CFG, "sub_1", f);
    expect(r.cancelAtPeriodEnd).toBe(true);
    expect(calls[0].url).toBe("https://test.dodopayments.com/subscriptions/sub_1");
    expect(calls[0].init.method).toBe("PATCH");
    // Dodo's documented period-end cancellation. Adding status "cancelled" would end the subscription at once.
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ cancel_at_next_billing_date: true, cancel_reason: "cancelled_by_customer" });
  });
  it("fails when Dodo does not confirm the subscription will stop renewing", async () => {
    await expect(cancelAtPeriodEnd(CFG, "sub_1", fetchOf(json(sub({ cancel_at_next_billing_date: false }))).f)).rejects.toMatchObject({ retryable: false });
    await expect(cancelAtPeriodEnd(CFG, "sub_1", fetchOf(json({ message: "Invalid" }, 422)).f)).rejects.toMatchObject({ retryable: false, status: 422 });
    await expect(cancelAtPeriodEnd(CFG, "sub_1", fetchOf(json({}, 503)).f)).rejects.toMatchObject({ retryable: true });
  });
  it("resumes a renewal that was set to stop", async () => {
    const { f, calls } = fetchOf(json(sub({ cancel_at_next_billing_date: false })));
    expect((await resumeRenewal(CFG, "sub_1", f)).cancelAtPeriodEnd).toBe(false);
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ cancel_at_next_billing_date: false });
    await expect(resumeRenewal(CFG, "sub_1", fetchOf(json(sub({ cancel_at_next_billing_date: true }))).f)).rejects.toThrow(DodoError);
  });
  it("rejects bad ids", async () => {
    await expect(cancelAtPeriodEnd(CFG, "../x", fetchOf(json(sub())).f)).rejects.toThrow(DodoError);
    await expect(resumeRenewal(CFG, "a/b", fetchOf(json(sub())).f)).rejects.toThrow(DodoError);
    await expect(getSubscription(CFG, "a b", fetchOf(json(sub())).f)).rejects.toThrow(DodoError);
    await expect(changePlan(CFG, "../x", { productId: "p", metadata: {} }, fetchOf(json({})).f)).rejects.toThrow(DodoError);
    await expect(previewChangePlan(CFG, "../x", { productId: "p", metadata: {} }, fetchOf(json({})).f)).rejects.toThrow(DodoError);
  });
});

describe("upgrading a subscription in place", () => {
  const input = { productId: "pdt_adv", metadata: { toprot_tx_ref: "toprot-x", toprot_kind: "plan_change" } };
  it("asks for the new product, charged now for the rest of the period, keeping the billing date, and only if the charge succeeds", async () => {
    const { f, calls } = fetchOf(json({ payment_id: "pay_up1", invoice_id: null }));
    expect(await changePlan(CFG, "sub_1", input, f)).toEqual({ paymentId: "pay_up1" });
    expect(calls[0].url).toBe("https://test.dodopayments.com/subscriptions/sub_1/change-plan");
    expect(calls[0].init.method).toBe("POST");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      product_id: "pdt_adv", quantity: 1, proration_billing_mode: "prorated_immediately_keep_cycle", effective_at: "immediately",
      on_payment_failure: "prevent_change", metadata: { toprot_tx_ref: "toprot-x", toprot_kind: "plan_change" },
    });
  });
  it("copes with an answer that names no payment, and never passes on an id that could change a request path", async () => {
    expect(await changePlan(CFG, "sub_1", input, fetchOf(json({})).f)).toEqual({ paymentId: null });
    expect(await changePlan(CFG, "sub_1", input, fetchOf(new Response(null, { status: 200 })).f)).toEqual({ paymentId: null });
    expect(await changePlan(CFG, "sub_1", input, fetchOf(json({ payment_id: "../payments" })).f)).toEqual({ paymentId: null });
  });
  it("reports a change already in progress as final, and provider trouble as retryable", async () => {
    await expect(changePlan(CFG, "sub_1", input, fetchOf(json({ message: "PendingPlanChangeExists" }, 409)).f)).rejects.toMatchObject({ retryable: false, status: 409 });
    await expect(changePlan(CFG, "sub_1", input, fetchOf(json({}, 503)).f)).rejects.toMatchObject({ retryable: true });
  });
  it("previews the immediate charge in major units with the same request, and returns null for an answer it cannot read", async () => {
    const { f, calls } = fetchOf(json({ immediate_charge: { effective_at: "immediately", line_items: [], summary: { total_amount: 412, tax: 12, currency: "usd", customer_credits: -388 } }, new_plan: {} }));
    expect(await previewChangePlan(CFG, "sub_1", input, f)).toEqual({ total: 4.12, tax: 0.12, currency: "USD" });
    expect(calls[0].url).toBe("https://test.dodopayments.com/subscriptions/sub_1/change-plan/preview");
    expect(JSON.parse(String(calls[0].init.body))).toMatchObject({ product_id: "pdt_adv", proration_billing_mode: "prorated_immediately_keep_cycle" });
    expect(await previewChangePlan(CFG, "sub_1", input, fetchOf(json({ something: "else" })).f)).toBeNull();
  });
});

describe("verifyDodoWebhook (Standard Webhooks)", () => {
  const BODY = '{"test": 2432232314}';
  const ID = "msg_p5jXN8AQM9LWM0D4loKWxJek", TS = "1614265330";
  const now = Number(TS) * 1000;

  it("matches the published Standard Webhooks example (a known answer from outside this code)", () => {
    const sig = "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=";
    expect(verifyDodoWebhook(CFG, { id: ID, timestamp: TS, signature: sig }, BODY, now)).toBe(true);
    expect(sign(ID, TS, BODY)).toBe(sig);
  });
  it("rejects a changed body, id, timestamp or secret", () => {
    const good = sign(ID, TS, BODY);
    expect(verifyDodoWebhook(CFG, { id: ID, timestamp: TS, signature: good }, BODY + " ", now)).toBe(false);
    expect(verifyDodoWebhook(CFG, { id: "msg_other", timestamp: TS, signature: good }, BODY, now)).toBe(false);
    expect(verifyDodoWebhook(CFG, { id: ID, timestamp: String(Number(TS) + 1), signature: good }, BODY, now)).toBe(false);
    expect(verifyDodoWebhook({ ...CFG, webhookSecret: "whsec_" + Buffer.from("another secret value").toString("base64") }, { id: ID, timestamp: TS, signature: good }, BODY, now)).toBe(false);
  });
  it("accepts any matching signature among several, and ignores other versions", () => {
    const good = sign(ID, TS, BODY);
    expect(verifyDodoWebhook(CFG, { id: ID, timestamp: TS, signature: `v1,AAAA ${good}` }, BODY, now)).toBe(true);
    expect(verifyDodoWebhook(CFG, { id: ID, timestamp: TS, signature: good.replace("v1,", "v2,") }, BODY, now)).toBe(false);
    expect(verifyDodoWebhook(CFG, { id: ID, timestamp: TS, signature: "v1,notbase64!!" }, BODY, now)).toBe(false);
  });
  it("rejects missing headers, a missing secret, and anything outside the five minute window (replays)", () => {
    const good = sign(ID, TS, BODY);
    expect(verifyDodoWebhook(CFG, { id: null, timestamp: TS, signature: good }, BODY, now)).toBe(false);
    expect(verifyDodoWebhook(CFG, { id: ID, timestamp: null, signature: good }, BODY, now)).toBe(false);
    expect(verifyDodoWebhook(CFG, { id: ID, timestamp: TS, signature: null }, BODY, now)).toBe(false);
    expect(verifyDodoWebhook({ ...CFG, webhookSecret: null }, { id: ID, timestamp: TS, signature: good }, BODY, now)).toBe(false);
    expect(verifyDodoWebhook(CFG, { id: ID, timestamp: TS, signature: good }, BODY, now + 301_000)).toBe(false);
    expect(verifyDodoWebhook(CFG, { id: ID, timestamp: TS, signature: good }, BODY, now - 301_000)).toBe(false);
    expect(verifyDodoWebhook(CFG, { id: ID, timestamp: TS, signature: good }, BODY, now + 299_000)).toBe(true);
    expect(verifyDodoWebhook(CFG, { id: ID, timestamp: "not-a-number", signature: good }, BODY, now)).toBe(false);
  });
});

// ---- Fulfilment ----

type Order = { kind: string; product_key: string; meta?: Record<string, unknown>; team_id?: string; status?: string; provider_transaction_id?: string | null } | null;
type Call = { fn: string; args: Record<string, unknown> };
/**
 * products: Dodo ids by mapping kind ("plan", "pack", "addon", ...), overriding productId for that kind.
 * planOf: our plan mapping by Dodo product id (a lookup by product_id). byProviderPayment: orders found by the Dodo payment id kept in meta.
 * pendingBySub: the pending plan-change order on a subscription. recentBySub: any plan-change order on it started recently.
 * orders: orders by tx_ref (otherwise every order lookup answers `order`). lookupError: the payments lookups fail.
 */
function fakeDb(opts: { order?: Order; orders?: Record<string, Order>; productId?: string | null; products?: Record<string, string | null>; planOf?: Record<string, { kind: string; product_key: string }>; byProviderPayment?: Record<string, { tx_ref: string }>;
  pendingBySub?: Record<string, { tx_ref: string }>; recentBySub?: Record<string, { tx_ref: string }>; lookupError?: boolean; rpc?: Record<string, unknown>; rpcError?: string } = {}) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const db = {
    calls,
    rpc: async (fn: string, args: Record<string, unknown> = {}) => {
      calls.push({ fn, args });
      if (opts.rpcError === fn) return { data: null, error: { message: "db down" } };
      return { data: opts.rpc?.[fn] ?? { ok: true, status: "succeeded", kind: "pack" }, error: null };
    },
    from: (table: string) => ({
      select: () => {
        const q: Record<string, unknown> = {};
        let kind: string | null = null;
        const filters: Record<string, string> = {};
        q.eq = (col: string, val: string) => { filters[col] = val; if (col === "kind") kind = val; return q; };
        q.gte = (col: string, val: string) => { filters[`${col}>=`] = val; return q; };
        q.order = () => q;
        q.limit = () => q;
        q.maybeSingle = async () => {
          if (table === "payments" && opts.lookupError) return { data: null, error: { message: "db down" } };
          if (table === "payments" && "meta->>provider_payment_id" in filters) return { data: opts.byProviderPayment?.[filters["meta->>provider_payment_id"]] ?? null };
          if (table === "payments" && "meta->>provider_subscription_id" in filters) {
            const sub = filters["meta->>provider_subscription_id"];
            return { data: (filters.status === "pending" ? opts.pendingBySub?.[sub] : opts.recentBySub?.[sub]) ?? null };
          }
          if (table === "payments" && opts.orders && "tx_ref" in filters) return { data: opts.orders[filters.tx_ref] ?? null };
          if (table === "billing_provider_products" && "product_id" in filters) return { data: opts.planOf?.[filters.product_id] ?? null };
          if (table === "payments") return { data: opts.order === undefined ? { kind: "pack", product_key: "credits_2000" } : opts.order };
          const id = kind && opts.products && kind in opts.products ? opts.products[kind] : opts.productId === undefined ? "pdt_pack2000" : opts.productId;
          return { data: id ? { product_id: id } : null };
        };
        return q;
      },
    }),
  };
  return db as unknown as Parameters<typeof fulfilDodoPayment>[0] & { calls: typeof calls };
}
const REF = "toprot-11111111-2222-3333-4444-555555555555";
const pay = (over: Record<string, unknown> = {}) => json({ payment_id: "pay_1", status: "succeeded", total_amount: 499, tax: 0, currency: "USD", metadata: { toprot_tx_ref: REF }, subscription_id: null, product_cart: [{ product_id: "pdt_pack2000", quantity: 1 }], payment_method: "card", ...over });

describe("fulfilDodoPayment", () => {
  it("grants only after re-fetching the payment, passing what Dodo reports (before tax), and the webhook id for idempotency", async () => {
    const db = fakeDb();
    const r = await fulfilDodoPayment(db, CFG, { paymentId: "pay_1", eventKey: "dodo:evt1" }, fetchOf(pay({ total_amount: 549, tax: 50 })).f);
    expect(r).toEqual({ outcome: "fulfilled", kind: "pack" });
    expect(db.calls[0]).toEqual({ fn: "billing_fulfill_payment", args: { p_tx_ref: REF, p_provider_txn: "pay_1", p_provider_status: "successful", p_amount: 4.99, p_currency: "USD", p_method: "card", p_event_key: "dodo:evt1" } });
  });
  it("rejects a payment for a different product than the one sold, or extra items, without granting", async () => {
    for (const cart of [[{ product_id: "pdt_cheap", quantity: 1 }], [{ product_id: "pdt_pack2000", quantity: 1 }, { product_id: "pdt_x", quantity: 1 }], []]) {
      const db = fakeDb();
      expect(await fulfilDodoPayment(db, CFG, { paymentId: "pay_1" }, fetchOf(pay({ product_cart: cart })).f)).toEqual({ outcome: "rejected", code: "product_mismatch" });
      expect(db.calls).toHaveLength(0);
    }
  });
  it("rejects when no Dodo product is configured for the order", async () => {
    const db = fakeDb({ productId: null });
    expect(await fulfilDodoPayment(db, CFG, { paymentId: "pay_1" }, fetchOf(pay()).f)).toEqual({ outcome: "rejected", code: "product_not_configured" });
    expect(db.calls).toHaveLength(0);
  });
  it("waits for a payment that is still processing, and records a failed one as failed", async () => {
    const a = fakeDb();
    expect(await fulfilDodoPayment(a, CFG, { paymentId: "pay_1" }, fetchOf(pay({ status: "processing" })).f)).toEqual({ outcome: "pending" });
    expect(a.calls).toHaveLength(0);
    const b = fakeDb({ rpc: { billing_fulfill_payment: { ok: true, status: "failed" } } });
    expect(await fulfilDodoPayment(b, CFG, { paymentId: "pay_1" }, fetchOf(pay({ status: "failed" })).f)).toEqual({ outcome: "failed" });
    expect(b.calls[0].args.p_provider_status).toBe("failed");
  });
  it("ignores payments that are not ours: no reference and no subscription, an unknown order", async () => {
    const a = fakeDb();
    expect(await fulfilDodoPayment(a, CFG, { paymentId: "pay_1" }, fetchOf(pay({ metadata: {} })).f)).toEqual({ outcome: "ignored" });
    expect(await fulfilDodoPayment(a, CFG, { paymentId: "pay_1" }, fetchOf(pay({ metadata: { toprot_tx_ref: "not-our-format" } })).f)).toEqual({ outcome: "ignored" });
    expect(await fulfilDodoPayment(fakeDb({ order: null }), CFG, { paymentId: "pay_1" }, fetchOf(pay()).f)).toEqual({ outcome: "ignored" });
    expect(a.calls).toHaveLength(0);
  });
  it("is safe to repeat", async () => {
    const db = fakeDb({ rpc: { billing_fulfill_payment: { ok: true, duplicate: true, status: "succeeded" } } });
    expect(await fulfilDodoPayment(db, CFG, { paymentId: "pay_1" }, fetchOf(pay()).f)).toEqual({ outcome: "duplicate" });
  });
  it("passes the database's refusals through (amount mismatch) and retries on database trouble", async () => {
    expect(await fulfilDodoPayment(fakeDb({ rpc: { billing_fulfill_payment: { ok: false, code: "mismatch" } } }), CFG, { paymentId: "pay_1" }, fetchOf(pay({ total_amount: 100 })).f)).toEqual({ outcome: "rejected", code: "mismatch" });
    await expect(fulfilDodoPayment(fakeDb({ rpcError: "billing_fulfill_payment" }), CFG, { paymentId: "pay_1" }, fetchOf(pay()).f)).rejects.toMatchObject({ retryable: true });
    await expect(fulfilDodoPayment(fakeDb(), CFG, { paymentId: "pay_1" }, fetchOf(json({}, 503)).f)).rejects.toMatchObject({ retryable: true });
  });

  describe("subscriptions", () => {
    const order: Order = { kind: "subscription", product_key: "pro" };
    const subResp = (productId = "pdt_pro") => json({ subscription_id: "sub_1", status: "active", product_id: productId, cancel_at_next_billing_date: false });
    it("verifies the subscription's product, grants the period, and links the subscription id to the customer", async () => {
      const db = fakeDb({ order, productId: "pdt_pro", rpc: { billing_fulfill_payment: { ok: true, status: "succeeded", kind: "subscription" } } });
      const r = await fulfilDodoPayment(db, CFG, { paymentId: "pay_1" }, fetchOf(pay({ total_amount: 799, subscription_id: "sub_1", product_cart: null }), subResp()).f);
      expect(r).toEqual({ outcome: "fulfilled", kind: "subscription" });
      expect(db.calls.map((c) => c.fn)).toEqual(["billing_fulfill_payment", "billing_link_provider_subscription"]);
      expect(db.calls[1].args).toEqual({ p_tx_ref: REF, p_provider_subscription_id: "sub_1" });
    });
    it("rejects a subscription to a different product than Pro", async () => {
      const db = fakeDb({ order, productId: "pdt_pro" });
      expect(await fulfilDodoPayment(db, CFG, { paymentId: "pay_1" }, fetchOf(pay({ subscription_id: "sub_1", product_cart: null }), subResp("pdt_other")).f)).toEqual({ outcome: "rejected", code: "product_mismatch" });
      expect(db.calls).toHaveLength(0);
    });
    it("rejects an order for a subscription whose payment is not a subscription payment", async () => {
      const db = fakeDb({ order, productId: "pdt_pro" });
      expect(await fulfilDodoPayment(db, CFG, { paymentId: "pay_1" }, fetchOf(pay({ subscription_id: null })).f)).toEqual({ outcome: "rejected", code: "not_a_subscription_payment" });
    });
    it("turns an automatic renewal (no reference of ours, but a known subscription) into a verified payment", async () => {
      const db = fakeDb({ order, productId: "pdt_pro", rpc: { billing_start_renewal_payment: { ok: true, tx_ref: "renewal-dodo-pay_2" + "0".repeat(8) }, billing_fulfill_payment: { ok: true, status: "succeeded", kind: "subscription" } } });
      const r = await fulfilDodoPayment(db, CFG, { paymentId: "pay_2" }, fetchOf(pay({ payment_id: "pay_2", metadata: {}, total_amount: 799, subscription_id: "sub_1", product_cart: null }), subResp()).f);
      expect(r).toEqual({ outcome: "fulfilled", kind: "subscription" });
      expect(db.calls.map((c) => c.fn)).toEqual(["billing_start_renewal_payment", "billing_fulfill_payment"]);
      expect(db.calls[0].args).toEqual({ p_provider: "dodo", p_provider_subscription_id: "sub_1", p_provider_payment_id: "pay_2", p_plan: null, p_interval: null });
    });
    it("records a renewal at the plan Dodo now bills, when that product is one of our plans", async () => {
      const db = fakeDb({ order: { kind: "subscription", product_key: "advanced" }, productId: "pdt_adv", planOf: { pdt_adv: { kind: "plan", product_key: "advanced" } },
        rpc: { billing_start_renewal_payment: { ok: true, tx_ref: "renewal-dodo-pay_3" + "0".repeat(8) }, billing_fulfill_payment: { ok: true, status: "succeeded", kind: "subscription" } } });
      const { f, calls } = fetchOf(pay({ payment_id: "pay_3", metadata: {}, total_amount: 1599, subscription_id: "sub_1", product_cart: null }), subResp("pdt_adv"));
      expect((await fulfilDodoPayment(db, CFG, { paymentId: "pay_3" }, f)).outcome).toBe("fulfilled");
      expect(db.calls[0].args).toMatchObject({ p_plan: "advanced", p_interval: "month" });
      // The subscription is read once and reused for the product check.
      expect(calls.map((c) => c.url.replace(CFG.baseUrl, ""))).toEqual(["/payments/pay_3", "/subscriptions/sub_1"]);
    });
    it("still records a renewal on a database that does not have the plan-change migration yet", async () => {
      const calls: Call[] = [];
      const db = fakeDb({ order, productId: "pdt_pro", rpc: { billing_start_renewal_payment: { ok: true, tx_ref: "renewal-dodo-pay_4" + "0".repeat(8) }, billing_fulfill_payment: { ok: true, status: "succeeded", kind: "subscription" } } });
      const rpc = db.rpc.bind(db);
      // The old function refuses the two extra arguments, as PostgREST does when no function has them.
      (db as unknown as { rpc: (fn: string, args?: Record<string, unknown>) => Promise<unknown> }).rpc = async (fn, args = {}) => {
        calls.push({ fn, args });
        if (fn === "billing_start_renewal_payment" && "p_plan" in args) return { data: null, error: { message: "Could not find the function" } } as never;
        return rpc(fn, args);
      };
      expect((await fulfilDodoPayment(db, CFG, { paymentId: "pay_4" }, fetchOf(pay({ payment_id: "pay_4", metadata: {}, total_amount: 799, subscription_id: "sub_1", product_cart: null }), subResp()).f)).outcome).toBe("fulfilled");
      expect(calls.map((c) => [c.fn, "p_plan" in c.args])).toEqual([["billing_start_renewal_payment", true], ["billing_start_renewal_payment", false], ["billing_fulfill_payment", false]]);
    });
    it("ignores a renewal for a subscription we do not know", async () => {
      const db = fakeDb({ rpc: { billing_start_renewal_payment: { ok: false, code: "unknown_subscription" }, team_start_renewal_payment: { ok: false, code: "unknown_subscription" } } });
      expect(await fulfilDodoPayment(db, CFG, { paymentId: "pay_2" }, fetchOf(pay({ metadata: {}, subscription_id: "sub_zzz" }), subResp("pdt_x")).f)).toEqual({ outcome: "ignored" });
      expect(db.calls.map((c) => c.fn)).toEqual(["billing_start_renewal_payment", "team_start_renewal_payment"]);
    });
    // Dodo may copy the subscription's checkout metadata (our reference to the FIRST order) onto later charges.
    const RENEW = "renewal-dodo-pay_2" + "0".repeat(8);
    const renewOk = { billing_start_renewal_payment: { ok: true, tx_ref: RENEW }, billing_fulfill_payment: { ok: true, status: "succeeded", kind: "subscription" } };
    const later = (over: Record<string, unknown> = {}) => pay({ payment_id: "pay_2", total_amount: 799, subscription_id: "sub_1", product_cart: null, ...over });
    it("records a renewal as a renewal even when it carries the first order's reference", async () => {
      const db = fakeDb({ order, productId: "pdt_pro", rpc: renewOk });
      expect((await fulfilDodoPayment(db, CFG, { paymentId: "pay_2" }, fetchOf(later({ charge_type: "renewal" }), subResp()).f)).outcome).toBe("fulfilled");
      expect(db.calls.map((c) => c.fn)).toEqual(["billing_start_renewal_payment", "billing_fulfill_payment"]);
      expect(db.calls[1].args).toMatchObject({ p_tx_ref: RENEW, p_provider_txn: "pay_2" });
    });
    it("treats a charge whose reference names an order another charge already paid as a renewal, when Dodo gives no charge type", async () => {
      const db = fakeDb({ order: { ...order, status: "succeeded", provider_transaction_id: "pay_1" }, productId: "pdt_pro", rpc: renewOk });
      expect((await fulfilDodoPayment(db, CFG, { paymentId: "pay_2" }, fetchOf(later(), subResp()).f)).outcome).toBe("fulfilled");
      expect(db.calls.map((c) => c.fn)).toEqual(["billing_start_renewal_payment", "billing_fulfill_payment"]);
      expect(db.calls[1].args.p_tx_ref).toBe(RENEW);
    });
    it("keeps a repeated delivery of the first payment on its own order", async () => {
      const db = fakeDb({ order: { ...order, status: "succeeded", provider_transaction_id: "pay_1" }, productId: "pdt_pro", rpc: { billing_fulfill_payment: { ok: true, duplicate: true, status: "succeeded" } } });
      expect(await fulfilDodoPayment(db, CFG, { paymentId: "pay_1" }, fetchOf(pay({ total_amount: 799, subscription_id: "sub_1", product_cart: null, charge_type: "new" }), subResp()).f)).toEqual({ outcome: "duplicate" });
      expect(db.calls.map((c) => [c.fn, c.args.p_tx_ref])).toEqual([["billing_fulfill_payment", REF]]);
    });
    it("asks Dodo to retry when the order lookup fails, rather than dropping the charge", async () => {
      await expect(fulfilDodoPayment(fakeDb({ order, lookupError: true }), CFG, { paymentId: "pay_2" }, fetchOf(later(), subResp()).f)).rejects.toMatchObject({ retryable: true });
    });
    it("does not start a renewal for a payment that did not succeed", async () => {
      const db = fakeDb();
      expect(await fulfilDodoPayment(db, CFG, { paymentId: "pay_2" }, fetchOf(pay({ metadata: {}, subscription_id: "sub_1", status: "failed" })).f)).toEqual({ outcome: "ignored" });
      expect(db.calls).toHaveLength(0);
    });
  });

  describe("upgrades in place (plan changes)", () => {
    const UP = "toprot-99999999-2222-3333-4444-555555555555";
    const order: Order = { kind: "subscription", product_key: "advanced", meta: { plan_change: true, from_plan: "pro", provider_subscription_id: "sub_1" } };
    const ok = { billing_fulfill_payment: { ok: true, status: "succeeded", kind: "subscription", plan_change: true } };
    const charge = (over: Record<string, unknown> = {}) => pay({ payment_id: "pay_up", metadata: { toprot_tx_ref: UP }, total_amount: 412, tax: 12, subscription_id: "sub_1", product_cart: null, charge_type: "plan_change", ...over });
    const subOn = (productId: string) => json({ subscription_id: "sub_1", status: "active", product_id: productId, cancel_at_next_billing_date: false });

    it("applies the upgrade once the charge is verified and the subscription is on the new product, without re-linking the subscription", async () => {
      const db = fakeDb({ order, products: { plan: "pdt_adv" }, rpc: ok });
      expect(await fulfilDodoPayment(db, CFG, { paymentId: "pay_up", eventKey: "dodo:e1" }, fetchOf(charge(), subOn("pdt_adv")).f)).toEqual({ outcome: "fulfilled", kind: "subscription" });
      expect(db.calls.map((c) => c.fn)).toEqual(["billing_fulfill_payment"]);
      expect(db.calls[0].args).toMatchObject({ p_tx_ref: UP, p_provider_txn: "pay_up", p_provider_status: "successful", p_amount: 4, p_currency: "USD" });
    });
    it("asks Dodo to retry when the charge is reported before the subscription is on the new product, and grants nothing", async () => {
      const db = fakeDb({ order, products: { plan: "pdt_adv" }, rpc: ok });
      await expect(fulfilDodoPayment(db, CFG, { paymentId: "pay_up" }, fetchOf(charge(), subOn("pdt_pro")).f)).rejects.toMatchObject({ retryable: true });
      expect(db.calls).toHaveLength(0);
    });
    it("refuses a charge on a different subscription from the one the upgrade was started for", async () => {
      const db = fakeDb({ order, products: { plan: "pdt_adv" }, rpc: ok });
      expect(await fulfilDodoPayment(db, CFG, { paymentId: "pay_up" }, fetchOf(charge({ subscription_id: "sub_other" }), subOn("pdt_adv")).f)).toEqual({ outcome: "rejected", code: "subscription_mismatch" });
      expect(db.calls).toHaveLength(0);
    });
    it("records a failed upgrade charge as failed", async () => {
      const db = fakeDb({ order, products: { plan: "pdt_adv" }, rpc: { billing_fulfill_payment: { ok: true, status: "failed" } } });
      expect(await fulfilDodoPayment(db, CFG, { paymentId: "pay_up" }, fetchOf(charge({ status: "failed" })).f)).toEqual({ outcome: "failed" });
      expect(db.calls[0].args.p_provider_status).toBe("failed");
    });
    it("matches an upgrade charge that lacks our reference by the payment id Dodo gave us, never treating it as a renewal", async () => {
      const db = fakeDb({ order, products: { plan: "pdt_adv" }, byProviderPayment: { pay_up: { tx_ref: UP } }, rpc: ok });
      expect((await fulfilDodoPayment(db, CFG, { paymentId: "pay_up" }, fetchOf(charge({ metadata: {} }), subOn("pdt_adv")).f)).outcome).toBe("fulfilled");
      expect(db.calls.map((c) => c.fn)).toEqual(["billing_fulfill_payment"]);
      expect(db.calls[0].args.p_tx_ref).toBe(UP);
    });
    it("matches an upgrade charge carrying the first checkout's reference to the pending upgrade on that subscription", async () => {
      const first: Order = { kind: "subscription", product_key: "pro", status: "succeeded", provider_transaction_id: "pay_1" };
      const db = fakeDb({ orders: { [REF]: first, [UP]: order }, products: { plan: "pdt_adv" }, pendingBySub: { sub_1: { tx_ref: UP } }, rpc: ok });
      expect((await fulfilDodoPayment(db, CFG, { paymentId: "pay_up" }, fetchOf(charge({ metadata: { toprot_tx_ref: REF } }), subOn("pdt_adv")).f)).outcome).toBe("fulfilled");
      expect(db.calls.map((c) => [c.fn, c.args.p_tx_ref])).toEqual([["billing_fulfill_payment", UP]]);
    });
    it("matches an upgrade charge that arrives before its payment id is stored, by the pending upgrade on the subscription", async () => {
      const db = fakeDb({ orders: { [UP]: order }, products: { plan: "pdt_adv" }, pendingBySub: { sub_1: { tx_ref: UP } }, rpc: ok });
      expect((await fulfilDodoPayment(db, CFG, { paymentId: "pay_up" }, fetchOf(charge({ metadata: {} }), subOn("pdt_adv")).f)).outcome).toBe("fulfilled");
      expect(db.calls[0].args.p_tx_ref).toBe(UP);
    });
    it("asks Dodo to retry an unmatched upgrade charge while an upgrade we started on that subscription is under an hour old", async () => {
      const db = fakeDb({ order, products: { plan: "pdt_adv" }, recentBySub: { sub_1: { tx_ref: UP } }, rpc: ok });
      await expect(fulfilDodoPayment(db, CFG, { paymentId: "pay_up" }, fetchOf(charge({ metadata: {} }), subOn("pdt_adv")).f)).rejects.toMatchObject({ retryable: true });
      expect(db.calls).toHaveLength(0);
    });
    it("ignores a plan change made elsewhere (no reference, no matching order) instead of recording it as a renewal", async () => {
      const db = fakeDb({ order, products: { plan: "pdt_adv" }, rpc: ok });
      const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
      expect(await fulfilDodoPayment(db, CFG, { paymentId: "pay_up" }, fetchOf(charge({ metadata: {} }), subOn("pdt_adv")).f)).toEqual({ outcome: "ignored" });
      expect(db.calls).toHaveLength(0);
      spy.mockRestore();
    });
  });
});

describe("fulfilDodoPayment for Teams", () => {
  const TEAM = "11111111-aaaa-bbbb-cccc-222222222222";
  const products = { plan: "pdt_team", addon: "adn_seat" };
  const teamSub = (addons: unknown[] = []) => json({ subscription_id: "sub_t", status: "active", product_id: "pdt_team", addons });
  const teamPay = (cents: number) => pay({ total_amount: cents, subscription_id: "sub_t", product_cart: null });
  const ok = (kind: string) => ({ billing_fulfill_payment: { ok: true, status: "succeeded", kind } });

  it("accepts a new Teams subscription whose seat add-on matches the extra seats sold, and links it to the team", async () => {
    const db = fakeDb({ order: { kind: "team_subscription", product_key: "team", meta: { paid_seats: 5, extra_seats: 2 }, team_id: TEAM }, products, rpc: ok("team_subscription") });
    expect(await fulfilDodoPayment(db, CFG, { paymentId: "pay_1" }, fetchOf(teamPay(4199), teamSub([{ addon_id: "adn_seat", quantity: 2 }])).f)).toEqual({ outcome: "fulfilled", kind: "team_subscription" });
    expect(db.calls.map((c) => c.fn)).toEqual(["billing_fulfill_payment", "team_link_provider_subscription"]);
  });
  it("accepts the base seats with no add-on at all", async () => {
    const db = fakeDb({ order: { kind: "team_subscription", product_key: "team", meta: { paid_seats: 3, extra_seats: 0 }, team_id: TEAM }, products, rpc: ok("team_subscription") });
    expect((await fulfilDodoPayment(db, CFG, { paymentId: "pay_1" }, fetchOf(teamPay(2999), teamSub()).f)).outcome).toBe("fulfilled");
  });
  it("rejects a Teams subscription that carries a different number of seats than was sold, without granting", async () => {
    for (const addons of [[], [{ addon_id: "adn_seat", quantity: 1 }], [{ addon_id: "adn_seat", quantity: 3 }]]) {
      const db = fakeDb({ order: { kind: "team_subscription", product_key: "team", meta: { paid_seats: 5, extra_seats: 2 }, team_id: TEAM }, products });
      expect(await fulfilDodoPayment(db, CFG, { paymentId: "pay_1" }, fetchOf(teamPay(4199), teamSub(addons)).f)).toEqual({ outcome: "rejected", code: "seat_mismatch" });
      expect(db.calls).toHaveLength(0);
    }
  });
  it("rejects extra seats when the seat add-on is not configured", async () => {
    const db = fakeDb({ order: { kind: "team_subscription", product_key: "team", meta: { paid_seats: 5, extra_seats: 2 }, team_id: TEAM }, products: { plan: "pdt_team", addon: null } });
    expect(await fulfilDodoPayment(db, CFG, { paymentId: "pay_1" }, fetchOf(teamPay(4199), teamSub([{ addon_id: "adn_seat", quantity: 2 }])).f)).toEqual({ outcome: "rejected", code: "product_not_configured" });
  });
  it("after seats bought mid-period are granted, raises the seat add-on on the team's Dodo subscription without charging", async () => {
    const db = fakeDb({
      order: { kind: "team_seats", product_key: "team_seat", meta: { add: 2 }, team_id: TEAM }, products: { plan: "pdt_team", addon: "adn_seat" },
      rpc: { ...ok("team_seats"), team_seat_sync_due: [{ team_id: TEAM, provider_subscription_id: "sub_t", extra_seats: 4 }], team_seat_sync_done: true },
    });
    // The one-off seat product happens to share the "plan" mapping kind with the Teams product in this fake.
    const { f, calls } = fetchOf(pay({ total_amount: 1200, product_cart: [{ product_id: "pdt_team", quantity: 2 }] }), teamSub([{ addon_id: "adn_seat", quantity: 2 }]), json({}));
    expect((await fulfilDodoPayment(db, CFG, { paymentId: "pay_1" }, f)).outcome).toBe("fulfilled");
    expect(db.calls.map((c) => c.fn)).toEqual(["billing_fulfill_payment", "team_seat_sync_due", "team_seat_sync_done"]);
    expect(db.calls[1].args).toEqual({ p_team: TEAM, p_limit: 50 });
    expect(calls[2].url).toBe("https://test.dodopayments.com/subscriptions/sub_t/change-plan");
    expect(JSON.parse(String(calls[2].init.body))).toMatchObject({ product_id: "pdt_team", proration_billing_mode: "do_not_bill", addons: [{ addon_id: "adn_seat", quantity: 4 }] });
  });
  it("still reports the seats as granted when Dodo cannot be reached for the add-on change (the team stays flagged for retry)", async () => {
    const db = fakeDb({
      order: { kind: "team_seats", product_key: "team_seat", meta: { add: 1 }, team_id: TEAM }, products: { plan: "pdt_team", addon: "adn_seat" },
      rpc: { ...ok("team_seats"), team_seat_sync_due: [{ team_id: TEAM, provider_subscription_id: "sub_t", extra_seats: 1 }] },
    });
    const r = await fulfilDodoPayment(db, CFG, { paymentId: "pay_1" }, fetchOf(pay({ total_amount: 600, product_cart: [{ product_id: "pdt_team", quantity: 1 }] }), json({}, 503)).f);
    expect(r.outcome).toBe("fulfilled");
    expect(db.calls.map((c) => c.fn)).not.toContain("team_seat_sync_done");
  });
});

describe("syncDodoSubscription", () => {
  it("marks renewal as stopped when Dodo says it will not renew, and as continuing otherwise", async () => {
    const run = async (sub: Record<string, unknown>) => { const db = fakeDb(); await syncDodoSubscription(db, CFG, "sub_1", fetchOf(json({ subscription_id: "sub_1", product_id: "p", ...sub })).f); return db.calls[0].args.p_cancel; };
    expect(await run({ status: "active", cancel_at_next_billing_date: false })).toBe(false);
    expect(await run({ status: "active", cancel_at_next_billing_date: true })).toBe(true);
    for (const status of ["cancelled", "expired", "failed", "on_hold"]) expect(await run({ status })).toBe(true);
  });
  it("retries on database trouble", async () => {
    await expect(syncDodoSubscription(fakeDb({ rpcError: "billing_mark_subscription_cancel" }), CFG, "sub_1", fetchOf(json({ subscription_id: "sub_1", status: "active" })).f)).rejects.toMatchObject({ retryable: true });
  });
});
