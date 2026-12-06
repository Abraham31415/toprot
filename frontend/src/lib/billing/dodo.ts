import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";

// Dodo Payments (https://docs.dodopayments.com), a merchant of record. Server-side only; the API key and webhook secret come
// from the environment and are never logged or sent to the browser. Every network call takes an injectable fetch.
//
//   Create a hosted checkout:  POST {base}/checkouts                      -> { session_id, checkout_url }
//   Look up a payment:         GET  {base}/payments/{payment_id}          -> status, total_amount, tax, currency, metadata, ...
//   Look up a subscription:    GET  {base}/subscriptions/{subscription_id}
//   Cancel or resume renewal:  PATCH {base}/subscriptions/{subscription_id}                (cancel_at_next_billing_date only)
//   Upgrade in place:          POST {base}/subscriptions/{subscription_id}/change-plan  (prorated now, billing date kept)
//   Preview an upgrade:        POST {base}/subscriptions/{subscription_id}/change-plan/preview
//   Set add-on quantities:     POST {base}/subscriptions/{subscription_id}/change-plan  (do_not_bill: no charge, billing date kept)
//   Webhooks:                 Standard Webhooks (headers webhook-id, webhook-timestamp, webhook-signature)
//
// Test keys (dodo_test_...) work only against test.dodopayments.com; live keys (dodo_live_...) only against live.dodopayments.com.

export type DodoConfig = {
  apiKey: string;
  /** The signing secret of the webhook endpoint (starts with whsec_). Without it the webhook endpoint refuses everything. */
  webhookSecret: string | null;
  baseUrl: string;
  mode: "test" | "live";
  /** Live keys are refused unless BILLING_LIVE_ENABLED=true, so a live key cannot be used by accident. */
  liveEnabled: boolean;
};

export function loadDodoConfig(env: Record<string, string | undefined> = process.env): DodoConfig | null {
  const apiKey = env.DODO_PAYMENTS_API_KEY?.trim();
  if (!apiKey) return null;
  const mode: "test" | "live" = /^dodo_live_/.test(apiKey) ? "live" : "test";
  return {
    apiKey,
    webhookSecret: env.DODO_PAYMENTS_WEBHOOK_SECRET?.trim() || null,
    baseUrl: (env.DODO_PAYMENTS_BASE_URL?.trim() || (mode === "live" ? "https://live.dodopayments.com" : "https://test.dodopayments.com")).replace(/\/$/, ""),
    mode,
    liveEnabled: env.BILLING_LIVE_ENABLED === "true",
  };
}

export function dodoCheckoutReady(cfg: DodoConfig | null): { ok: true } | { ok: false; message: string } {
  if (!cfg) return { ok: false, message: "Payments are not switched on yet." };
  if (!cfg.webhookSecret) return { ok: false, message: "Payments are not fully set up yet." };
  if (cfg.mode === "live" && !cfg.liveEnabled) return { ok: false, message: "Payments are not open yet." };
  return { ok: true };
}

export const newDodoTxRef = () => `toprot-${randomUUID()}`;

export class DodoError extends Error {
  constructor(message: string, public readonly retryable: boolean, public readonly status?: number) {
    super(message);
    this.name = "DodoError";
  }
}

type Fetch = typeof fetch;

async function call(cfg: DodoConfig, path: string, init: RequestInit, f: Fetch): Promise<unknown> {
  let res: Response;
  try {
    res = await f(`${cfg.baseUrl}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${cfg.apiKey}`, "Content-Type": "application/json", Accept: "application/json", ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
  } catch (err) {
    // The cause (never the key or the request) is kept in the message so it shows up in server logs.
    const why = err instanceof Error ? `${err.name}: ${err.message}`.slice(0, 160) : "unknown";
    throw new DodoError(`The payment provider could not be reached (${why}).`, true);
  }
  let body: unknown = null;
  try { body = await res.json(); } catch { /* not JSON */ }
  if (!res.ok) {
    const retryable = res.status >= 500 || res.status === 429;
    const m = (body as { message?: unknown })?.message;
    throw new DodoError(typeof m === "string" ? m.slice(0, 200) : `HTTP ${res.status}`, retryable, res.status);
  }
  return body;
}

// ---- Checkout ----

export type CheckoutInput = {
  productId: string;
  quantity?: number;
  /** Add-ons on the (subscription) product, for example extra team seats. They renew with the subscription. */
  addons?: { addonId: string; quantity: number }[];
  returnUrl: string;
  email: string;
  metadata: Record<string, string>;
};

const CheckoutResponse = z.object({ session_id: z.string(), checkout_url: z.string().url() });

export async function createCheckout(cfg: DodoConfig, i: CheckoutInput, f: Fetch = fetch): Promise<{ link: string; sessionId: string }> {
  const addons = (i.addons ?? []).filter((a) => a.quantity > 0).map((a) => ({ addon_id: a.addonId, quantity: a.quantity }));
  const body = await call(cfg, "/checkouts", {
    method: "POST",
    body: JSON.stringify({
      product_cart: [{ product_id: i.productId, quantity: i.quantity ?? 1, ...(addons.length ? { addons } : {}) }],
      customer: { email: i.email },
      return_url: i.returnUrl,
      // Our prices are in USD, so lock the currency: the amount can then be compared with what we expect.
      billing_currency: "USD",
      feature_flags: { allow_currency_selection: false },
      metadata: i.metadata,
    }),
  }, f);
  const parsed = CheckoutResponse.safeParse(body);
  if (!parsed.success) throw new DodoError("The payment provider returned an unexpected response.", false);
  const link = new URL(parsed.data.checkout_url);
  // Only ever send a customer to Dodo's own checkout.
  if (link.protocol !== "https:" || !/(^|\.)dodopayments\.com$/i.test(link.hostname)) throw new DodoError("The payment provider returned an unexpected link.", false);
  return { link: link.toString(), sessionId: parsed.data.session_id };
}

// ---- Verification ----

const PaymentResponse = z.object({
  payment_id: z.string(),
  status: z.string().nullish(),
  total_amount: z.number(),
  tax: z.number().nullish(),
  currency: z.string(),
  metadata: z.record(z.string(), z.unknown()).nullish(),
  subscription_id: z.string().nullish(),
  product_cart: z.array(z.object({ product_id: z.string(), quantity: z.number() })).nullish(),
  payment_method: z.string().nullish(),
  checkout_session_id: z.string().nullish(),
  /** new, renewal, plan_change or on_demand. */
  charge_type: z.string().nullish(),
});

export type VerifiedPayment = {
  paymentId: string;
  status: string;
  /** Amount before tax in major units (7.99 for $7.99). Dodo adds tax on top, so this is what is compared with our price. */
  preTaxAmount: number;
  currency: string;
  metadata: Record<string, unknown>;
  subscriptionId: string | null;
  productIds: string[];
  method: string | null;
  /** What the charge is for, as Dodo reports it (new, renewal, plan_change, on_demand), or null when it does not say. */
  chargeType: string | null;
};

const PAYMENT_ID = /^[A-Za-z0-9_-]{3,100}$/;
// Currencies with no minor unit. Dodo reports amounts in the currency's smallest unit.
const ZERO_DECIMAL = new Set(["JPY", "KRW", "UGX", "VND", "CLP", "RWF"]);
const toMajor = (minor: number, currency: string) => (ZERO_DECIMAL.has(currency) ? minor : minor / 100);

export async function getPayment(cfg: DodoConfig, paymentId: string, f: Fetch = fetch): Promise<VerifiedPayment> {
  if (!PAYMENT_ID.test(paymentId)) throw new DodoError("Invalid payment id.", false);
  const p = PaymentResponse.safeParse(await call(cfg, `/payments/${encodeURIComponent(paymentId)}`, { method: "GET" }, f));
  if (!p.success) throw new DodoError("The payment provider returned an unexpected response.", false);
  const d = p.data;
  const currency = d.currency.toUpperCase();
  return {
    paymentId: d.payment_id,
    status: (d.status ?? "unknown").toLowerCase(),
    preTaxAmount: Math.round(toMajor(d.total_amount - (d.tax ?? 0), currency) * 100) / 100,
    currency,
    metadata: (d.metadata ?? {}) as Record<string, unknown>,
    subscriptionId: d.subscription_id ?? null,
    productIds: (d.product_cart ?? []).filter((c) => c.quantity > 0).map((c) => c.product_id),
    method: d.payment_method ?? null,
    chargeType: d.charge_type ? d.charge_type.toLowerCase() : null,
  };
}

const SubscriptionResponse = z.object({
  subscription_id: z.string(),
  status: z.string(),
  product_id: z.string().nullish(),
  cancel_at_next_billing_date: z.boolean().nullish(),
  next_billing_date: z.string().nullish(),
  addons: z.array(z.object({ addon_id: z.string(), quantity: z.number() })).nullish(),
});
export type SubscriptionAddon = { addonId: string; quantity: number };
export type SubscriptionInfo = { subscriptionId: string; status: string; productId: string | null; cancelAtPeriodEnd: boolean; nextBillingDate: string | null; addons: SubscriptionAddon[] };

const toSub = (body: unknown): SubscriptionInfo => {
  const p = SubscriptionResponse.safeParse(body);
  if (!p.success) throw new DodoError("The payment provider returned an unexpected response.", false);
  return {
    subscriptionId: p.data.subscription_id, status: p.data.status.toLowerCase(), productId: p.data.product_id ?? null, cancelAtPeriodEnd: p.data.cancel_at_next_billing_date === true, nextBillingDate: p.data.next_billing_date ?? null,
    addons: (p.data.addons ?? []).map((a) => ({ addonId: a.addon_id, quantity: a.quantity })),
  };
};

/** Units of one add-on on a subscription (0 when it is not there). */
export const addonQuantity = (sub: SubscriptionInfo, addonId: string) => sub.addons.filter((a) => a.addonId === addonId).reduce((n, a) => n + a.quantity, 0);

export async function getSubscription(cfg: DodoConfig, subscriptionId: string, f: Fetch = fetch): Promise<SubscriptionInfo> {
  if (!PAYMENT_ID.test(subscriptionId)) throw new DodoError("Invalid subscription id.", false);
  return toSub(await call(cfg, `/subscriptions/${encodeURIComponent(subscriptionId)}`, { method: "GET" }, f));
}

/**
 * Stops renewal at the end of the paid period (`cancel_at_next_billing_date: true`). The subscription stays active until then, so the
 * customer keeps what they paid for. It must NOT also send `status: "cancelled"`: that is Dodo's immediate cancellation.
 * Throws if Dodo does not confirm the subscription will stop renewing.
 */
export async function cancelAtPeriodEnd(cfg: DodoConfig, subscriptionId: string, f: Fetch = fetch): Promise<SubscriptionInfo> {
  return setRenewal(cfg, subscriptionId, false, f);
}

/** Undoes cancelAtPeriodEnd while the subscription is still active: it renews again on its billing date. */
export async function resumeRenewal(cfg: DodoConfig, subscriptionId: string, f: Fetch = fetch): Promise<SubscriptionInfo> {
  return setRenewal(cfg, subscriptionId, true, f);
}

async function setRenewal(cfg: DodoConfig, subscriptionId: string, renew: boolean, f: Fetch): Promise<SubscriptionInfo> {
  if (!PAYMENT_ID.test(subscriptionId)) throw new DodoError("Invalid subscription id.", false);
  const sub = toSub(await call(cfg, `/subscriptions/${encodeURIComponent(subscriptionId)}`, {
    method: "PATCH",
    body: JSON.stringify(renew ? { cancel_at_next_billing_date: false } : { cancel_at_next_billing_date: true, cancel_reason: "cancelled_by_customer" }),
  }, f));
  if (sub.cancelAtPeriodEnd === renew) throw new DodoError(`The payment provider did not confirm the change (subscription ${sub.status}).`, false);
  return sub;
}

// ---- Plan change (upgrade in place) ----

export type PlanChangeInput = { productId: string; metadata: Record<string, string> };

/**
 * The request body of an in-place upgrade: the new plan's product, charged at once for the rest of the current period, keeping the
 * billing date (so our paid period and Dodo's next billing date stay the same), and NOT applied unless that charge succeeds.
 */
const planChangeBody = (i: PlanChangeInput) => ({
  product_id: i.productId,
  quantity: 1,
  proration_billing_mode: "prorated_immediately_keep_cycle",
  effective_at: "immediately",
  on_payment_failure: "prevent_change",
  metadata: i.metadata,
});

const ChangePlanResponse = z.object({ payment_id: z.string().nullish() }).passthrough();

/** Asks Dodo to move the subscription to another product now. Returns the id of the payment that settles it, when Dodo gives one. */
export async function changePlan(cfg: DodoConfig, subscriptionId: string, i: PlanChangeInput, f: Fetch = fetch): Promise<{ paymentId: string | null }> {
  if (!PAYMENT_ID.test(subscriptionId)) throw new DodoError("Invalid subscription id.", false);
  const body = await call(cfg, `/subscriptions/${encodeURIComponent(subscriptionId)}/change-plan`, { method: "POST", body: JSON.stringify(planChangeBody(i)) }, f);
  const p = ChangePlanResponse.safeParse(body ?? {});
  const id = p.success ? p.data.payment_id ?? null : null;
  return { paymentId: id && PAYMENT_ID.test(id) ? id : null };
}

const PreviewResponse = z.object({
  immediate_charge: z.object({ summary: z.object({ total_amount: z.number(), currency: z.string(), tax: z.number().nullish() }) }),
});

/**
 * What Dodo would charge now for the same change (POST .../change-plan/preview), in major units. Null when the preview cannot be read,
 * so the caller can fall back to its own estimate. Nothing is changed or charged.
 */
export async function previewChangePlan(cfg: DodoConfig, subscriptionId: string, i: PlanChangeInput, f: Fetch = fetch): Promise<{ total: number; tax: number | null; currency: string } | null> {
  if (!PAYMENT_ID.test(subscriptionId)) throw new DodoError("Invalid subscription id.", false);
  const body = await call(cfg, `/subscriptions/${encodeURIComponent(subscriptionId)}/change-plan/preview`, { method: "POST", body: JSON.stringify(planChangeBody(i)) }, f);
  const p = PreviewResponse.safeParse(body);
  if (!p.success) return null;
  const currency = p.data.immediate_charge.summary.currency.toUpperCase();
  const tax = p.data.immediate_charge.summary.tax;
  return { total: toMajor(p.data.immediate_charge.summary.total_amount, currency), tax: tax == null ? null : toMajor(tax, currency), currency };
}

/**
 * Sets the add-on quantities of a subscription without charging anything now and without moving the billing date
 * (proration_billing_mode do_not_bill, effective immediately): the next renewal bills the new quantities. Dodo replaces the whole
 * add-on list, so the caller passes every add-on the subscription should keep. The product stays the same.
 */
export async function setSubscriptionAddons(cfg: DodoConfig, subscriptionId: string, i: { productId: string; addons: SubscriptionAddon[] }, f: Fetch = fetch): Promise<void> {
  if (!PAYMENT_ID.test(subscriptionId)) throw new DodoError("Invalid subscription id.", false);
  await call(cfg, `/subscriptions/${encodeURIComponent(subscriptionId)}/change-plan`, {
    method: "POST",
    body: JSON.stringify({
      product_id: i.productId,
      quantity: 1,
      proration_billing_mode: "do_not_bill",
      effective_at: "immediately",
      addons: i.addons.filter((a) => a.quantity > 0).map((a) => ({ addon_id: a.addonId, quantity: a.quantity })),
    }),
  }, f);
}

// ---- Webhook authentication (Standard Webhooks) ----

const TOLERANCE_S = 5 * 60;

export type WebhookHeaders = { id: string | null; timestamp: string | null; signature: string | null };

/**
 * Verifies a Standard Webhooks delivery against the RAW request body: HMAC-SHA256 over "{id}.{timestamp}.{body}" with the
 * base64-decoded secret (the part after "whsec_"), compared in constant time against every "v1,<signature>" entry. Rejects
 * deliveries whose timestamp is more than five minutes from now, so a captured request cannot be replayed later.
 */
export function verifyDodoWebhook(cfg: DodoConfig, headers: WebhookHeaders, rawBody: string, nowMs: number = Date.now()): boolean {
  if (!cfg.webhookSecret || !headers.id || !headers.timestamp || !headers.signature) return false;
  if (!/^\d{9,12}$/.test(headers.timestamp)) return false;
  if (Math.abs(nowMs / 1000 - Number(headers.timestamp)) > TOLERANCE_S) return false;
  const secretText = cfg.webhookSecret.startsWith("whsec_") ? cfg.webhookSecret.slice(6) : cfg.webhookSecret;
  let key: Buffer;
  try { key = Buffer.from(secretText, "base64"); } catch { return false; }
  if (key.length === 0) return false;
  const expected = createHmac("sha256", key).update(`${headers.id}.${headers.timestamp}.${rawBody}`).digest();
  for (const part of headers.signature.split(" ")) {
    const [version, sig] = part.split(",");
    if (version !== "v1" || !sig) continue;
    const given = Buffer.from(sig, "base64");
    if (given.length === expected.length && timingSafeEqual(given, expected)) return true;
  }
  return false;
}
