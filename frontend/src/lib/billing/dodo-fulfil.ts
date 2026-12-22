import type { SupabaseClient } from "@supabase/supabase-js";
import { markIfTest } from "./test-mark";
import { addonQuantity, DodoError, getPayment, getSubscription, type DodoConfig, type SubscriptionInfo, type VerifiedPayment } from "./dodo";
import { syncDueTeamSeats } from "./team-seats";

// The only route by which a Dodo payment turns into a subscription or credits. The webhook body and the browser redirect are
// hints. The payment is always re-fetched from Dodo with our API key, then checked: it must have succeeded, carry OUR
// reference (set when we created the checkout) or belong to a subscription we know, be for the product we sold for that
// order, and be at least our price before tax in USD. Only then does billing_fulfill_payment grant anything, and it
// re-checks amount and currency itself and is idempotent.

export type DodoOutcome =
  | { outcome: "fulfilled"; kind?: string; userId?: string }
  | { outcome: "duplicate" }
  | { outcome: "failed" }
  | { outcome: "pending" }
  | { outcome: "ignored" }
  | { outcome: "rejected"; code: string };

type Fetch = typeof fetch;
const TX_REF = /^toprot-[0-9a-f-]{36}$/;

async function expectedProductId(db: SupabaseClient, kind: string, productKey: string, interval = "month"): Promise<string | null> {
  const plan = ["subscription", "team_subscription", "team_seats"].includes(kind);
  const { data } = await db.from("billing_provider_products").select("product_id").eq("provider", "dodo").eq("kind", !plan ? "pack" : kind === "subscription" && interval === "year" ? "plan_annual" : "plan").eq("product_key", productKey).maybeSingle();
  return (data?.product_id as string | undefined) ?? null;
}

/** Which of our personal plans (and billing interval) a Dodo subscription product is, or null when it is not one. */
async function planForProduct(db: SupabaseClient, productId: string): Promise<{ plan: string; interval: "month" | "year" } | null> {
  const { data } = await db.from("billing_provider_products").select("kind, product_key").eq("provider", "dodo").eq("product_id", productId).maybeSingle();
  if (!data || (data.kind !== "plan" && data.kind !== "plan_annual")) return null;
  return { plan: String(data.product_key), interval: data.kind === "plan_annual" ? "year" : "month" };
}

export async function fulfilDodoPayment(db: SupabaseClient, cfg: DodoConfig, input: { paymentId: string; eventKey?: string | null }, f: Fetch = fetch): Promise<DodoOutcome> {
  // Throws DodoError(retryable) on network or provider trouble, so a webhook can ask Dodo to retry.
  const p: VerifiedPayment = await getPayment(cfg, input.paymentId, f);
  const waiting = ["processing", "requires_customer_action", "requires_merchant_action", "requires_payment_method", "requires_confirmation", "requires_capture", "partially_captured", "partially_captured_and_capturable", "unknown"];
  if (waiting.includes(p.status)) return { outcome: "pending" };

  // Which of our orders is this? A first payment or an upgrade carries our reference; a renewal is identified by its subscription.
  let txRef = typeof p.metadata.toprot_tx_ref === "string" && TX_REF.test(p.metadata.toprot_tx_ref) ? p.metadata.toprot_tx_ref : null;
  let isRenewal = false;
  let sub: SubscriptionInfo | null = null;
  if (!txRef && p.chargeType === "plan_change" && p.subscriptionId) {
    // An upgrade whose charge does not carry our reference: matched by the payment id Dodo returned when we asked for the change.
    const { data: mine } = await db.from("payments").select("tx_ref").eq("provider", "dodo").eq("meta->>provider_payment_id", p.paymentId).maybeSingle();
    if (typeof mine?.tx_ref === "string") txRef = mine.tx_ref;
    else {
      // A plan change made somewhere other than our billing page is not a renewal: recording it as one would compare a prorated
      // charge with a whole period's price, or extend the period. Leave it for a person to look at.
      console.error(JSON.stringify({ evt: "dodo_unmatched_plan_change", payment: p.paymentId }));
      return { outcome: "ignored" };
    }
  }
  if (!txRef) {
    isRenewal = true;
    if (!p.subscriptionId) return { outcome: "ignored" };
    if (p.status !== "succeeded") return { outcome: "ignored" };
    // Renew at the plan Dodo now bills, in case the subscription's product was changed at Dodo without a payment we recorded.
    sub = await getSubscription(cfg, p.subscriptionId, f);
    const billed = sub.productId ? await planForProduct(db, sub.productId) : null;
    const base = { p_provider: "dodo", p_provider_subscription_id: p.subscriptionId, p_provider_payment_id: p.paymentId };
    let renewal = await db.rpc("billing_start_renewal_payment", { ...base, p_plan: billed?.plan ?? null, p_interval: billed?.interval ?? null });
    // A database without migration 20261215090000 has only the three-argument function: renew from our own record, as before.
    if (renewal.error) renewal = await db.rpc("billing_start_renewal_payment", base);
    if (renewal.error) throw new DodoError("Could not record the payment.", true);
    // Not a personal subscription: it may be a team's.
    if ((renewal.data as { code?: string } | null)?.code === "unknown_subscription") {
      renewal = await db.rpc("team_start_renewal_payment", { p_provider: "dodo", p_provider_subscription_id: p.subscriptionId, p_provider_payment_id: p.paymentId });
      if (renewal.error) throw new DodoError("Could not record the payment.", true);
    }
    const r = renewal.data as { ok?: boolean; tx_ref?: string };
    if (!r.ok || !r.tx_ref) return { outcome: "ignored" };
    txRef = r.tx_ref;
  }

  const { data: order } = await db.from("payments").select("kind, product_key, billing_interval, meta, team_id, user_id").eq("tx_ref", txRef).maybeSingle();
  if (!order) return { outcome: "ignored" };
  const meta = (order.meta ?? null) as { plan_change?: unknown; provider_subscription_id?: unknown } | null;
  const planChange = order.kind === "subscription" && meta?.plan_change === true;

  if (p.status === "succeeded") {
    // Product identity. A pack must be exactly the one product we sold. A subscription payment names its subscription, whose
    // product must be our plan's.
    const expected = await expectedProductId(db, order.kind as string, order.product_key as string, (order.billing_interval as string | undefined) ?? "month");
    if (!expected) return { outcome: "rejected", code: "product_not_configured" };
    if (order.kind === "pack" || order.kind === "team_pack" || order.kind === "team_seats") {
      if (p.productIds.length !== 1 || p.productIds[0] !== expected) return { outcome: "rejected", code: "product_mismatch" };
    } else {
      if (!p.subscriptionId) return { outcome: "rejected", code: "not_a_subscription_payment" };
      // An upgrade must be paid on the very subscription it was started for.
      if (planChange && p.subscriptionId !== meta?.provider_subscription_id) return { outcome: "rejected", code: "subscription_mismatch" };
      sub ??= await getSubscription(cfg, p.subscriptionId, f);
      if (sub.productId !== expected) {
        // The upgrade's charge can be reported a moment before Dodo has switched the product: let the webhook retry rather than refuse.
        if (planChange) throw new DodoError("The plan change is not applied at the payment provider yet.", true);
        return { outcome: "rejected", code: "product_mismatch" };
      }
      // A new Teams subscription must carry exactly the extra seats that were sold as the seat add-on, so its renewals bill them.
      if (order.kind === "team_subscription" && !isRenewal) {
        const extra = Number((order.meta as { extra_seats?: unknown } | null)?.extra_seats ?? 0) || 0;
        const { data: addon } = await db.from("billing_provider_products").select("product_id").eq("provider", "dodo").eq("kind", "addon").eq("product_key", "team_seat").maybeSingle();
        const addonId = (addon?.product_id as string | undefined) ?? null;
        if (extra > 0 && !addonId) return { outcome: "rejected", code: "product_not_configured" };
        if (addonId && addonQuantity(sub, addonId) !== extra) return { outcome: "rejected", code: "seat_mismatch" };
      }
    }
  }

  await markIfTest(db, txRef, cfg.mode);
  const { data, error } = await db.rpc("billing_fulfill_payment", {
    p_tx_ref: txRef, p_provider_txn: p.paymentId, p_provider_status: p.status === "succeeded" ? "successful" : p.status,
    p_amount: p.preTaxAmount, p_currency: p.currency, p_method: p.method, p_event_key: input.eventKey ?? null,
  });
  if (error) throw new DodoError("Could not record the payment.", true);
  const r = (data ?? {}) as { ok?: boolean; code?: string; duplicate?: boolean; status?: string; kind?: string };
  if (r.ok === true) {
    if (r.duplicate) return { outcome: "duplicate" };
    if (r.status === "failed") return { outcome: "failed" };
    if (order.kind === "team_subscription" && p.subscriptionId && !isRenewal) {
      await db.rpc("team_link_provider_subscription", { p_tx_ref: txRef, p_provider_subscription_id: p.subscriptionId });
    }
    if (order.kind === "subscription" && p.subscriptionId && !isRenewal && !planChange) {
      // Remember the provider's subscription id so renewals and cancellation can be matched to this customer.
      await db.rpc("billing_link_provider_subscription", { p_tx_ref: txRef, p_provider_subscription_id: p.subscriptionId });
    }
    if (order.kind === "team_seats" && typeof order.team_id === "string") {
      // The seats are granted. Raise the seat add-on on the team's Dodo subscription so renewals bill them; if Dodo cannot be
      // reached now, the team stays flagged and the daily maintenance job retries.
      await syncDueTeamSeats(db, cfg, { teamId: order.team_id }, f).catch(() => undefined);
    }
    const userId = typeof order.user_id === "string" ? order.user_id : undefined;
    return { outcome: "fulfilled", kind: r.kind, ...(userId ? { userId } : {}) };
  }
  if (r.code === "unknown_reference") return { outcome: "ignored" };
  return { outcome: "rejected", code: r.code ?? "rejected" };
}

/** Subscription lifecycle events: keep our "will it renew" flag in step with Dodo. Access never depends on it. */
export async function syncDodoSubscription(db: SupabaseClient, cfg: DodoConfig, subscriptionId: string, f: Fetch = fetch): Promise<void> {
  const sub = await getSubscription(cfg, subscriptionId, f);
  const stopped = sub.cancelAtPeriodEnd || ["cancelled", "expired", "failed", "on_hold"].includes(sub.status);
  const { error } = await db.rpc("billing_mark_subscription_cancel", { p_provider: "dodo", p_provider_subscription_id: subscriptionId, p_cancel: stopped });
  if (error) throw new DodoError("Could not record the subscription change.", true);
  // The same news for a team subscription with this id (a no-op when the id is a personal subscription).
  const state = ["on_hold", "failed"].includes(sub.status) ? "on_hold" : sub.status === "expired" ? "expired" : sub.cancelAtPeriodEnd || sub.status === "cancelled" ? "cancel_at_period_end" : "active";
  const t = await db.rpc("team_sync_subscription", { p_provider: "dodo", p_provider_subscription_id: subscriptionId, p_state: state });
  if (t.error) throw new DodoError("Could not record the subscription change.", true);
}
