"use server";

import { markIfTest } from "@/lib/billing/test-mark";
import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { SITE_URL } from "@/lib/site";
import { checkoutReady, createCheckout as flwCreateCheckout, FlwError, loadFlwConfig, newTxRef } from "@/lib/billing/flutterwave";
import { cancelAtPeriodEnd, changePlan, createCheckout as dodoCreateCheckout, DodoError, getSubscription, loadDodoConfig, newDodoTxRef, previewChangePlan, resumeRenewal as dodoResumeRenewal, type DodoConfig } from "@/lib/billing/dodo";
import { fulfilDodoPayment } from "@/lib/billing/dodo-fulfil";
import { planTitle } from "@/lib/billing/plan-name";
import { activeProvider, providerReady } from "@/lib/billing/provider";

// Starts a payment. A pending payment row is written FIRST, at the price stored in the database; only then is the customer
// sent to the payment provider. Nothing is granted here: credits and subscriptions are issued only after the backend has
// independently verified the payment with the provider (see lib/billing/dodo-fulfil.ts and fulfil.ts).

const MESSAGES: Record<string, string> = {
  invalid_request: "That purchase could not be started.",
  unknown_product: "That item is not available.",
  currency_unavailable: "That item is not available in the chosen currency.",
  too_many_attempts: "You have started several payments in the last hour. Please wait a little and try again.",
  subscription_required: "Credit packs are for active paid subscribers. Subscribe to Pro or Advanced first, then you can add extra credits.",
  no_managed_subscription: "An upgrade in place needs an active subscription that renews automatically.",
  renewal_cancelled: "Your renewal is cancelled. Resume the renewal first, then upgrade.",
  same_plan: "You are already on that plan.",
  change_in_progress: "An upgrade is already being processed. This page shows it as soon as the payment is confirmed.",
};
const CHANGE_IN_PROGRESS = MESSAGES.change_in_progress;

function mapCreateError(created: { code?: string; renew_from?: string; renews_on?: string; available_from?: string }): string {
  const day = (iso?: string) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : "");
  if (created.code === "too_early") return `You can renew in the last few days of your billing period${created.renew_from ? `, from ${day(created.renew_from)}` : ""}.`;
  if (created.code === "downgrade_at_period_end") return `Your current plan is paid until ${day(created.available_from)}. You can switch to a smaller plan once it ends; until then you keep everything you paid for.`;
  if (created.code === "already_subscribed") return `You already have an active subscription${created.renews_on ? ` that renews on ${day(created.renews_on)}` : ""}. It renews automatically, so there is nothing to buy.`;
  return MESSAGES[created.code ?? ""] ?? MESSAGES.invalid_request;
}

export async function startCheckout(kind: "subscription" | "pack", productKey: string, currency: string, interval: "month" | "year" = "month"): Promise<{ url?: string; error?: string }> {
  const ready = providerReady();
  if (!ready.ok) return { error: ready.message };
  if (!["subscription", "pack"].includes(kind) || !/^[a-z][a-z0-9_]{1,30}$/.test(productKey) || !/^[A-Z]{3}$/.test(currency) || !["month", "year"].includes(interval) || (kind === "pack" && interval !== "month")) return { error: MESSAGES.invalid_request };
  const supabase = await createClient();
  const admin = createAdminClient();
  // The sign-in check and the product lookup don't depend on each other, so they run together to open checkout sooner.
  const productRead = ready.provider === "dodo" && currency === "USD"
    ? Promise.resolve(admin.from("billing_provider_products").select("product_id").eq("provider", "dodo").eq("kind", kind === "pack" ? "pack" : interval === "year" ? "plan_annual" : "plan").eq("product_key", productKey).maybeSingle())
    : Promise.resolve({ data: null });
  const [{ data: { user } }, { data: prod }] = await Promise.all([supabase.auth.getUser(), productRead]);
  if (!user?.email) return { error: "Sign in to continue." };

  if (ready.provider === "dodo") {
    const cfg = loadDodoConfig()!;
    if (currency !== "USD") return { error: "Payments are in US dollars." };
    if (!prod?.product_id) return { error: "That item is not available for purchase yet." };
    const txRef = newDodoTxRef();
    const { data, error } = await admin.rpc("billing_create_payment", { p_user: user.id, p_kind: kind, p_product: productKey, p_currency: currency, p_tx_ref: txRef, p_provider: "dodo", p_interval: interval });
    if (error) return { error: "Could not start the payment. Please try again." };
    const created = data as { ok: boolean; code?: string; renew_from?: string; renews_on?: string; available_from?: string };
    if (!created.ok) return { error: mapCreateError(created) };
    await markIfTest(admin, txRef, cfg.mode);
    try {
      const { link, sessionId } = await dodoCreateCheckout(cfg, {
        productId: prod.product_id as string, returnUrl: `${SITE_URL}/billing/return?tx_ref=${txRef}`, email: user.email,
        metadata: { toprot_tx_ref: txRef, toprot_kind: kind, toprot_product: productKey, toprot_interval: interval },
      });
      // Keep what the database stored on the order (for a team: paid_seats and extra_seats, which fulfilment reads).
      const { data: row } = await admin.from("payments").select("meta").eq("tx_ref", txRef).maybeSingle();
      await admin.from("payments").update({ meta: { ...((row?.meta as Record<string, unknown> | null) ?? {}), checkout_session_id: sessionId } }).eq("tx_ref", txRef);
      return { url: link };
    } catch (e) {
      console.error(JSON.stringify({ evt: "dodo_checkout_error", mode: cfg.mode, base: cfg.baseUrl, status: e instanceof DodoError ? e.status ?? null : null, retryable: e instanceof DodoError ? e.retryable : null, msg: e instanceof Error ? e.message.slice(0, 240) : "unknown" }));
      await admin.from("payments").update({ status: "failed", failure_reason: "checkout_creation_failed" }).eq("tx_ref", txRef).eq("status", "pending");
      return { error: e instanceof DodoError && e.retryable ? "The payment provider is not responding. Please try again in a moment." : "Could not open the checkout. Please try again later." };
    }
  }

  // Flutterwave (only when it, and not Dodo, is the configured provider)
  const cfg = loadFlwConfig();
  const flwReady = checkoutReady(cfg);
  if (!flwReady.ok || !cfg) return { error: flwReady.ok ? "Payments are not switched on yet." : flwReady.message };
  const txRef = newTxRef();
  const { data, error } = await admin.rpc("billing_create_payment", { p_user: user.id, p_kind: kind, p_product: productKey, p_currency: currency, p_tx_ref: txRef, p_provider: "flutterwave", p_interval: interval });
  if (error) return { error: "Could not start the payment. Please try again." };
  const created = data as { ok: boolean; code?: string; amount?: number; renew_from?: string; renews_on?: string; available_from?: string };
  if (!created.ok) return { error: mapCreateError(created) };
  await markIfTest(admin, txRef, cfg.mode);
  let title = "ToProt";
  const term = interval === "year" ? "one year" : "one month";
  let description = kind === "subscription" ? `ToProt subscription, ${term}` : "ToProt AI credits";
  if (kind === "pack") {
    const { data: pack } = await admin.from("credit_packs").select("name").eq("pack_key", productKey).maybeSingle();
    if (pack?.name) description = `ToProt AI credits: ${pack.name}`;
  } else {
    const { data: plan } = await admin.from("plans").select("name").eq("plan_key", productKey).maybeSingle();
    if (plan?.name) { title = planTitle(plan.name as string); description = `${title}, ${term}`; }
  }
  try {
    const { link } = await flwCreateCheckout(cfg, {
      txRef, amount: Number(created.amount), currency, redirectUrl: `${SITE_URL}/billing/return`,
      customer: { email: user.email }, title, description, meta: { toprot_kind: kind, toprot_product: productKey },
    });
    return { url: link };
  } catch (e) {
    await admin.from("payments").update({ status: "failed", failure_reason: "checkout_creation_failed" }).eq("tx_ref", txRef).eq("status", "pending");
    return { error: e instanceof FlwError && e.retryable ? "The payment provider is not responding. Please try again in a moment." : "Could not open the checkout. Please try again later." };
  }
}

// ---- Automatic renewal and in-place upgrades (Dodo) ----

const NOT_RESPONDING = "The payment provider is not responding. Please try again in a moment.";
/** Dodo answered 404 for our subscription id: usually one made with the test keys, while the site now uses the live ones (or the
 *  other way round). Retrying cannot help, so say so instead of "try again". */
const notAtProvider = (what: string) => `The payment provider has no record of this subscription, so ${what} here. Your plan stays active until the end of the period you paid for. Please contact support.`;
const isNotFound = (e: unknown) => e instanceof DodoError && e.status === 404;

/** Server log line for a failed Dodo call: what failed and how, never the key or the customer. */
function logDodo(evt: string, cfg: DodoConfig, e: unknown) {
  console.error(JSON.stringify({ evt, mode: cfg.mode, status: e instanceof DodoError ? e.status ?? null : null, retryable: e instanceof DodoError ? e.retryable : null, msg: e instanceof Error ? e.message.slice(0, 240) : "unknown" }));
}

type Managed = { cfg: DodoConfig; admin: ReturnType<typeof createAdminClient>; userId: string; subId: string; cancelAtPeriodEnd: boolean; periodEnd: string | null; interval: "month" | "year" };

/** The signed-in person's subscription that Dodo renews. Its id comes from our own record of this user, never from the request. */
async function managedSubscription(): Promise<Managed | { error: string }> {
  if (activeProvider() !== "dodo") return { error: "Renewal is not managed here." };
  const cfg = loadDodoConfig();
  if (!cfg) return { error: "Payments are not switched on yet." };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Sign in to continue." };
  const admin = createAdminClient();
  const { data: sub } = await admin.from("ai_subscriptions").select("provider, provider_subscription_id, status, current_period_end, cancel_at_period_end, billing_interval").eq("user_id", user.id).maybeSingle();
  if (!sub || sub.provider !== "dodo" || !sub.provider_subscription_id) return { error: "You do not have a subscription that renews automatically." };
  return {
    cfg, admin, userId: user.id, subId: sub.provider_subscription_id as string, cancelAtPeriodEnd: sub.cancel_at_period_end === true,
    periodEnd: (sub.current_period_end as string | null) ?? null, interval: sub.billing_interval === "year" ? "year" : "month",
  };
}

async function recordRenewal(m: Managed, cancel: boolean) {
  const r = await m.admin.rpc("billing_mark_subscription_cancel", { p_provider: "dodo", p_provider_subscription_id: m.subId, p_cancel: cancel });
  // Dodo has already made the change; its subscription webhook records it here as well, so this is logged rather than reported.
  if (r.error || (r.data as { ok?: boolean } | null)?.ok !== true) console.error(JSON.stringify({ evt: "dodo_renewal_record_error", cancel, msg: r.error?.message?.slice(0, 200) ?? "no matching subscription" }));
}

/** Stops the automatic renewal. The customer keeps the plan until the end of the period they have paid for. */
export async function cancelRenewal(): Promise<{ error?: string }> {
  const m = await managedSubscription();
  if ("error" in m) return m;
  try {
    await cancelAtPeriodEnd(m.cfg, m.subId);
  } catch (e) {
    logDodo("dodo_cancel_error", m.cfg, e);
    if (isNotFound(e)) return { error: notAtProvider("its renewal cannot be cancelled") };
    // Already stopped at Dodo (for example from Dodo's own pages, or by an earlier attempt): record that rather than report a failure.
    const now = await getSubscription(m.cfg, m.subId).catch(() => null);
    if (!now || !(now.cancelAtPeriodEnd || ["cancelled", "expired"].includes(now.status))) {
      return { error: e instanceof DodoError && e.retryable ? NOT_RESPONDING : "Could not cancel the renewal. Please try again, or contact support." };
    }
  }
  await recordRenewal(m, true);
  revalidatePath("/billing");
  return {};
}

/** Turns the automatic renewal back on for a subscription that was set to end but has not ended yet. */
export async function resumeRenewal(): Promise<{ error?: string }> {
  const m = await managedSubscription();
  if ("error" in m) return m;
  if (!m.periodEnd || new Date(m.periodEnd).getTime() <= Date.now()) return { error: "This plan has already ended. Choose a plan below to subscribe again." };
  try {
    const now = await getSubscription(m.cfg, m.subId);
    if (now.status !== "active") return { error: "This subscription was closed at the payment provider, so it cannot be resumed. You keep your plan until the end of the paid period and can subscribe again after that." };
    if (now.cancelAtPeriodEnd) await dodoResumeRenewal(m.cfg, m.subId);
  } catch (e) {
    logDodo("dodo_resume_error", m.cfg, e);
    if (isNotFound(e)) return { error: notAtProvider("its renewal cannot be resumed") };
    return { error: e instanceof DodoError && e.retryable ? NOT_RESPONDING : "Could not resume the renewal. Please try again, or contact support." };
  }
  await recordRenewal(m, false);
  revalidatePath("/billing");
  return {};
}

export type UpgradeQuote = {
  planKey: string; planName: string;
  /** What is charged now for the rest of the current period. */
  charge: number; currency: string;
  /** True when the amount is the payment provider's own preview; false for our estimate. */
  exact: boolean;
  /** Tax included in `charge`, when the provider's preview states it. */
  tax: number | null;
  /** The new plan's full price per billing interval, and when it renews at that price. */
  newPrice: number; interval: "month" | "year"; renewsOn: string | null;
};

async function upgradeProduct(m: Managed, productKey: string): Promise<string | null> {
  const { data } = await m.admin.from("billing_provider_products").select("product_id").eq("provider", "dodo").eq("kind", m.interval === "year" ? "plan_annual" : "plan").eq("product_key", productKey).maybeSingle();
  return (data?.product_id as string | undefined) ?? null;
}

/** Checks that an in-place upgrade is allowed and works out what it costs now. Nothing is changed or charged. */
export async function previewUpgrade(productKey: string): Promise<{ quote?: UpgradeQuote; error?: string }> {
  if (!/^[a-z][a-z0-9_]{1,30}$/.test(productKey)) return { error: MESSAGES.invalid_request };
  const ready = providerReady();
  if (!ready.ok) return { error: ready.message };
  const m = await managedSubscription();
  if ("error" in m) return m;
  const { data, error } = await m.admin.rpc("billing_plan_change_quote", { p_user: m.userId, p_product: productKey, p_provider: "dodo" });
  if (error) return { error: "Could not check the upgrade. Please try again." };
  const q = data as { ok: boolean; code?: string; available_from?: string; estimate?: number; new_price?: number; interval?: string; renews_on?: string };
  if (!q.ok) return { error: mapCreateError(q) };
  const productId = await upgradeProduct(m, productKey);
  if (!productId) return { error: "That plan is not available for purchase yet." };
  const { data: plan } = await m.admin.from("plans").select("name").eq("plan_key", productKey).maybeSingle();
  const newPrice = Number(q.new_price);
  const quote: UpgradeQuote = {
    planKey: productKey, planName: planTitle((plan?.name as string | undefined) ?? productKey), charge: Number(q.estimate), currency: "USD", exact: false, tax: null,
    newPrice, interval: q.interval === "year" ? "year" : "month", renewsOn: q.renews_on ?? null,
  };
  try {
    const p = await previewChangePlan(m.cfg, m.subId, { productId, metadata: {} });
    // Use the provider's figure when it is plausible (in USD and no more than the full price plus tax); otherwise our estimate.
    if (p && p.currency === "USD" && p.total >= 0 && p.total <= newPrice * 1.5) Object.assign(quote, { charge: p.total, tax: p.tax, exact: true });
  } catch (e) {
    logDodo("dodo_preview_error", m.cfg, e);
    if (e instanceof DodoError && e.status === 409) return { error: CHANGE_IN_PROGRESS };
  }
  return { quote };
}

/**
 * Upgrades the subscription in place. A pending payment row is written first; Dodo then charges the difference for the rest of the
 * current period and keeps the billing date, and applies the new plan only if that charge succeeds. The new plan and its credits are
 * granted here only once the charge has been re-fetched from Dodo and verified (fulfilDodoPayment), exactly like any other payment;
 * otherwise the webhook does it when Dodo confirms.
 */
export async function upgradePlan(productKey: string): Promise<{ status?: "upgraded" | "processing"; error?: string }> {
  if (!/^[a-z][a-z0-9_]{1,30}$/.test(productKey)) return { error: MESSAGES.invalid_request };
  const ready = providerReady();
  if (!ready.ok) return { error: ready.message };
  const m = await managedSubscription();
  if ("error" in m) return m;
  const productId = await upgradeProduct(m, productKey);
  if (!productId) return { error: "That plan is not available for purchase yet." };
  const txRef = newDodoTxRef();
  const { data, error } = await m.admin.rpc("billing_start_plan_change", { p_user: m.userId, p_product: productKey, p_tx_ref: txRef, p_provider: "dodo" });
  if (error) return { error: "Could not start the upgrade. Please try again." };
  const started = data as { ok: boolean; code?: string; available_from?: string };
  if (!started.ok) return { error: mapCreateError(started) };
  await markIfTest(m.admin, txRef, m.cfg.mode);

  let paymentId: string | null;
  try {
    ({ paymentId } = await changePlan(m.cfg, m.subId, { productId, metadata: { toprot_tx_ref: txRef, toprot_kind: "plan_change", toprot_product: productKey } }));
  } catch (e) {
    logDodo("dodo_plan_change_error", m.cfg, e);
    if (e instanceof DodoError && !e.retryable) {
      await m.admin.from("payments").update({ status: "failed", failure_reason: "plan_change_refused" }).eq("tx_ref", txRef).eq("status", "pending");
      return { error: e.status === 409 ? CHANGE_IN_PROGRESS : e.status === 404 ? notAtProvider("it cannot be upgraded") : "The payment provider did not change your plan. Please try again later, or contact support." };
    }
    // No answer: the change may still go through. The order stays open, so a late confirmation from Dodo still applies it.
    revalidatePath("/billing");
    return { error: "The payment provider did not answer in time. Please wait a few minutes and refresh this page before trying again; if the upgrade went through, it shows here." };
  }

  if (paymentId) {
    // Lets the charge be matched to this order even if Dodo does not copy our reference onto it.
    const { data: row } = await m.admin.from("payments").select("meta").eq("tx_ref", txRef).maybeSingle();
    await m.admin.from("payments").update({ meta: { ...((row?.meta as Record<string, unknown> | null) ?? {}), provider_payment_id: paymentId } }).eq("tx_ref", txRef);
    try {
      const r = await fulfilDodoPayment(m.admin, m.cfg, { paymentId });
      if (r.outcome === "fulfilled" || r.outcome === "duplicate") { revalidatePath("/billing"); return { status: "upgraded" }; }
      if (r.outcome === "failed") { revalidatePath("/billing"); return { error: "The payment for the upgrade did not go through, so your plan was not changed. Please check your payment method and try again." }; }
      if (r.outcome === "rejected") console.error(JSON.stringify({ evt: "dodo_plan_change_rejected", code: r.code }));
    } catch { /* not confirmed yet: the webhook applies it once Dodo confirms the charge */ }
  }
  revalidatePath("/billing");
  return { status: "processing" };
}
