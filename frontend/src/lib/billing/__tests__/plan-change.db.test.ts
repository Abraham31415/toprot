/* eslint-disable @typescript-eslint/no-explicit-any -- rows from the scratch database are untyped */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// supabase/migrations/20261214090000_billing_plan_change.sql against a scratch Postgres with every migration applied: upgrading a
// subscription that Dodo renews (Pro to Advanced) in place, without cancelling it, with the prorated charge verified before anything
// changes, the paid period kept, and the new plan's extra credits prorated over the rest of the month.
let db: AdminDb;
const h = makeHelpers(() => db);
const K = 1000;
let feature = ""; let model = "";

beforeAll(async () => {
  db = await AdminDb.create();
  await db.pool.query("update public.ai_settings set value_num = 1000000000000 where key = 'platform_daily_budget_micro_usd'");
  await db.pool.query("update public.ai_settings set value_num = 1000 where key in ('max_ops_per_minute_per_user', 'max_concurrent_ops_per_user')");
  await db.pool.query("update public.billing_settings set value_num = 1000 where key = 'max_pending_payments_per_hour'");
  // Advanced is on sale in production (docs/billing.md); the migrations leave it off.
  await db.pool.query("update public.plans set active = true where plan_key = 'advanced'");
  feature = (await db.pool.query("select f.feature_key from public.ai_features f join public.plans p on p.plan_key = 'free' and f.feature_key = any (p.ai_features) where f.enabled order by 1 limit 1")).rows[0].feature_key;
  model = (await db.pool.query("select model_chain[1] m from public.ai_features where feature_key = $1", [feature])).rows[0].m;
}, 180_000);
afterAll(async () => { await db.close(); });

const ref = () => `toprot-${randomUUID()}`;
const n = (x: unknown) => Number(x);
const headroom = (user: string) => db.rpc<any>("ai_get_headroom", { p_user: user });
const quote = (user: string, product: string) => db.rpc<any>("billing_plan_change_quote", { p_user: user, p_product: product, p_provider: "dodo" });
const startChange = (user: string, product: string, txRef = ref()) => db.rpc<any>("billing_start_plan_change", { p_user: user, p_product: product, p_tx_ref: txRef, p_provider: "dodo" });
const fulfil = (txRef: string, amount: number, over: Record<string, unknown> = {}) =>
  db.rpc<any>("billing_fulfill_payment", { p_tx_ref: txRef, p_provider_txn: `pay_${randomUUID().slice(0, 12)}`, p_provider_status: "successful", p_amount: amount, p_currency: "USD", p_method: "card", p_event_key: null, ...over });
const subRow = async (user: string) => (await db.pool.query("select plan, status, current_period_start s, current_period_end e, billing_interval, cancel_at_period_end c from public.ai_subscriptions where user_id = $1", [user])).rows[0];

/** A subscription Dodo renews: `daysIn` days into a period of `days` days. */
async function subscribed(name: string, opts: { plan?: string; daysIn?: number; days?: number; interval?: "month" | "year"; provider?: string; managed?: boolean } = {}) {
  const u = await h.person(name);
  const { plan = "pro", daysIn = 15, days = 30, interval = "month", provider = "dodo", managed = true } = opts;
  await db.pool.query(
    `insert into public.ai_subscriptions (user_id, plan, status, current_period_start, current_period_end, provider, provider_subscription_id, billing_interval)
     values ($1, $2, 'active', now() - make_interval(days => $3), now() + make_interval(days => $4), $5, $6, $7)`,
    [u.id, plan, daysIn, days - daysIn, provider, managed ? `sub_${u.id.slice(0, 12)}` : null, interval]);
  return u;
}
async function spend(user: string) {
  const r = await db.rpc<any>("ai_reserve", { p_user: user, p_key: ref(), p_feature: feature, p_model: model, p_reserve_micro_usd: 20000 });
  expect(r.ok, JSON.stringify(r)).toBe(true);
  expect((await db.rpc<any>("ai_commit", { p_event: r.event_id, p_input: 1000, p_output: 200 })).ok).toBe(true);
}

describe("who can upgrade in place", () => {
  it("only an active subscription that Dodo renews and that is not set to end, and only to a higher personal plan on sale", async () => {
    expect((await quote((await h.person("NoSub")).id, "advanced")).code).toBe("no_managed_subscription");
    expect((await quote((await subscribed("Manual", { managed: false })).id, "advanced")).code).toBe("no_managed_subscription");
    expect((await quote((await subscribed("Flw", { provider: "flutterwave" })).id, "advanced")).code).toBe("no_managed_subscription");

    const ended = await subscribed("Ended");
    await db.pool.query("update public.ai_subscriptions set current_period_end = now() - interval '1 minute' where user_id = $1", [ended.id]);
    expect((await quote(ended.id, "advanced")).code).toBe("no_managed_subscription");

    const cancelled = await subscribed("Cancelled");
    await db.pool.query("update public.ai_subscriptions set cancel_at_period_end = true where user_id = $1", [cancelled.id]);
    expect((await quote(cancelled.id, "advanced")).code).toBe("renewal_cancelled");

    const pro = await subscribed("ProRules");
    expect((await quote(pro.id, "pro")).code).toBe("same_plan");
    expect((await quote(pro.id, "team")).code).toBe("unknown_product");
    expect((await quote(pro.id, "free")).code).toBe("unknown_product");
    expect((await quote((await subscribed("AdvDown", { plan: "advanced" })).id, "pro")).code).toBe("downgrade_at_period_end");

    await db.pool.query("update public.plans set active = false where plan_key = 'advanced'");
    try { expect((await quote(pro.id, "advanced")).code).toBe("unknown_product"); }
    finally { await db.pool.query("update public.plans set active = true where plan_key = 'advanced'"); }
  });

  it("quotes about the price difference for the part of the period still to run, at the subscription's own interval", async () => {
    const m = await subscribed("QuoteMonth", { daysIn: 15, days: 30 });
    const q = await quote(m.id, "advanced");
    expect(q).toMatchObject({ ok: true, from_plan: "pro", to_plan: "advanced", interval: "month", currency: "USD" });
    expect(n(q.new_price)).toBeCloseTo(15.99, 2);
    expect(n(q.estimate)).toBeCloseTo((15.99 - 7.99) / 2, 1);

    const y = await subscribed("QuoteYear", { daysIn: 73, days: 365, interval: "year" });
    const qy = await quote(y.id, "advanced");
    expect(qy.interval).toBe("year");
    expect(n(qy.new_price)).toBeCloseTo(159.9, 2);
    expect(n(qy.estimate)).toBeCloseTo((159.9 - 79.9) * 0.8, 0);
  });

  it("still refuses a second subscription by checkout while the first renews automatically", async () => {
    const u = await subscribed("NoDouble");
    expect((await db.rpc<any>("billing_create_payment", { p_user: u.id, p_kind: "subscription", p_product: "advanced", p_currency: "USD", p_tx_ref: ref(), p_provider: "dodo" })).code).toBe("already_subscribed");
  });
});

describe("starting an upgrade", () => {
  it("writes the pending order first, with what fulfilment needs, and allows one upgrade at a time", async () => {
    const u = await subscribed("Start");
    const tx = ref();
    const s = await startChange(u.id, "advanced", tx);
    expect(s).toMatchObject({ ok: true, tx_ref: tx, from_plan: "pro", interval: "month" });
    const pay = (await db.pool.query("select kind, product_key, status, amount, currency, billing_interval, meta from public.payments where tx_ref = $1", [tx])).rows[0];
    expect(pay).toMatchObject({ kind: "subscription", product_key: "advanced", status: "pending", currency: "USD", billing_interval: "month" });
    expect(pay.meta).toEqual({ plan_change: true, from_plan: "pro", provider_subscription_id: `sub_${u.id.slice(0, 12)}` });
    expect(n(pay.amount)).toBeCloseTo(n(s.estimate), 2);
    // Nothing changes until the payment is verified.
    expect((await subRow(u.id)).plan).toBe("pro");

    expect((await startChange(u.id, "advanced")).code).toBe("change_in_progress");
    // Once the earlier attempt is closed (failed), a new one may start.
    await db.pool.query("update public.payments set status = 'failed' where tx_ref = $1", [tx]);
    expect((await startChange(u.id, "advanced")).ok).toBe(true);
  });

  it("refuses bad references and providers", async () => {
    const u = await subscribed("StartBad");
    expect((await startChange(u.id, "advanced", "short")).code).toBe("invalid_request");
    expect((await db.rpc<any>("billing_start_plan_change", { p_user: u.id, p_product: "advanced", p_tx_ref: ref(), p_provider: "Bad Provider" })).code).toBe("invalid_request");
  });

  it("is for the server only", async () => {
    for (const fn of ["billing_plan_change_quote(uuid, text, text)", "billing_start_plan_change(uuid, text, text, text)", "billing_start_renewal_payment(text, text, text, text, text)"]) {
      for (const role of ["anon", "authenticated"]) {
        expect((await db.pool.query("select has_function_privilege($1, $2, 'execute') ok", [role, `public.${fn}`])).rows[0].ok, `${role} ${fn}`).toBe(false);
      }
      expect((await db.pool.query("select has_function_privilege('service_role', $1, 'execute') ok", [`public.${fn}`])).rows[0].ok).toBe(true);
    }
  });
});

describe("a verified upgrade", () => {
  it("switches the plan, keeps the paid period, records the real charge, and adds the new plan's extra credits for the rest of the month", async () => {
    const u = await subscribed("Upgrade", { daysIn: 15, days: 30 });
    await spend(u.id); // opens this month's credit row at Pro's 2,000
    const before = await subRow(u.id);
    const { tx_ref } = await startChange(u.id, "advanced");

    const r = await fulfil(tx_ref, 4.12);
    expect(r).toMatchObject({ ok: true, status: "succeeded", kind: "subscription", plan_change: true });
    const after = await subRow(u.id);
    expect(after.plan).toBe("advanced");
    expect(after.s.getTime()).toBe(before.s.getTime());
    expect(after.e.getTime()).toBe(before.e.getTime());

    // Half the month left: 2,000 + half of the 3,000 difference, not Advanced's full 5,000.
    const hr = await headroom(u.id);
    expect(hr.plan_key).toBe("advanced");
    expect(n(hr.allowance_mcr) / K).toBeCloseTo(2000 + 1500, -1);
    const grant = (await db.pool.query("select amount_mcr, pool, note from public.ai_credit_transactions where payment_id = (select id from public.payments where tx_ref = $1)", [tx_ref])).rows;
    expect(grant).toHaveLength(1);
    expect(n(grant[0].amount_mcr) / K).toBeCloseTo(1500, -1);
    expect(grant[0].note).toContain("Upgrade to");
    const pay = (await db.pool.query("select status, amount::text a, meta from public.payments where tx_ref = $1", [tx_ref])).rows[0];
    expect(pay.status).toBe("succeeded");
    expect(pay.a).toBe("4.12");
    expect(n(pay.meta.extra_credits_mcr)).toBe(n(grant[0].amount_mcr));

    // A repeated confirmation changes nothing.
    expect((await fulfil(tx_ref, 4.12)).duplicate).toBe(true);
    expect(n((await headroom(u.id)).allowance_mcr)).toBe(n(hr.allowance_mcr));
  });

  it("does not hand out the new plan's full month when the person has not used AI yet this month", async () => {
    const u = await subscribed("UpgradeFresh", { daysIn: 27, days: 30 });
    const { tx_ref } = await startChange(u.id, "advanced");
    expect((await fulfil(tx_ref, 0.8)).ok).toBe(true);
    const hr = await headroom(u.id);
    expect(n(hr.allowance_mcr) / K).toBeCloseTo(2000 + 300, -1);
    await spend(u.id);
    expect(n((await headroom(u.id)).allowance_mcr) / K).toBeCloseTo(2000 + 300, -1);
  });

  it("then renews at the new plan's full price, with its full monthly credits", async () => {
    const u = await subscribed("UpgradeRenew");
    const sid = `sub_${u.id.slice(0, 12)}`;
    const { tx_ref } = await startChange(u.id, "advanced");
    expect((await fulfil(tx_ref, 4)).ok).toBe(true);
    const r = await db.rpc<any>("billing_start_renewal_payment", { p_provider: "dodo", p_provider_subscription_id: sid, p_provider_payment_id: `pay_${randomUUID().slice(0, 10)}` });
    expect(r.ok).toBe(true);
    const pay = (await db.pool.query("select product_key, amount::text a from public.payments where tx_ref = $1", [r.tx_ref])).rows[0];
    expect(pay).toEqual({ product_key: "advanced", a: "15.99" });
    expect((await fulfil(r.tx_ref, 15.99)).ok).toBe(true);
    // The renewal's period starts after the paid one; once it is the current period, Advanced's full 5,000 apply.
    await db.pool.query("update public.ai_subscriptions set current_period_start = now() - interval '1 hour', current_period_end = now() + interval '30 days' where user_id = $1", [u.id]);
    expect(n((await headroom(u.id)).allowance_mcr)).toBe(5000 * K);
  });

  it("accepts the provider's own prorated amount, but not another currency", async () => {
    const u = await subscribed("UpgradeAmount");
    const a = await startChange(u.id, "advanced");
    expect((await fulfil(a.tx_ref, 0.01)).ok).toBe(true);
    const v = await subscribed("UpgradeCurrency");
    const b = await startChange(v.id, "advanced");
    expect((await fulfil(b.tx_ref, 4, { p_currency: "EUR" })).code).toBe("mismatch");
    expect((await subRow(v.id)).plan).toBe("pro");
  });

  it("changes nothing when the charge failed", async () => {
    const u = await subscribed("UpgradeFailed");
    const { tx_ref } = await startChange(u.id, "advanced");
    expect(await fulfil(tx_ref, 4, { p_provider_status: "failed" })).toMatchObject({ ok: true, status: "failed" });
    expect((await subRow(u.id)).plan).toBe("pro");
    expect(n((await db.pool.query("select count(*) c from public.ai_credit_transactions where user_id = $1", [u.id])).rows[0].c)).toBe(0);
  });

  it("is undone by a refund: back to the previous plan, with what is left of the extra credits taken back, and the subscription kept", async () => {
    const u = await subscribed("UpgradeRefund");
    await spend(u.id);
    const { tx_ref } = await startChange(u.id, "advanced");
    expect((await fulfil(tx_ref, 4)).ok).toBe(true);
    const id = (await db.pool.query("select id from public.payments where tx_ref = $1", [tx_ref])).rows[0].id;
    expect((await db.rpc<any>("billing_refund_payment", { p_payment: id, p_reason: "test refund" })).ok).toBe(true);
    const s = await subRow(u.id);
    expect(s).toMatchObject({ plan: "pro", status: "active" });
    expect(s.e.getTime()).toBeGreaterThan(Date.now());
    expect(n((await headroom(u.id)).allowance_mcr) / K).toBeCloseTo(2000, -1);
  });
});

describe("renewals follow the plan Dodo bills", () => {
  it("records the renewal at the plan and interval the backend found on the subscription, when it is a personal plan", async () => {
    const u = await subscribed("Healed");
    const sid = `sub_${u.id.slice(0, 12)}`;
    const renew = (plan: string | null, interval: string | null) =>
      db.rpc<any>("billing_start_renewal_payment", { p_provider: "dodo", p_provider_subscription_id: sid, p_provider_payment_id: `pay_${randomUUID().slice(0, 10)}`, p_plan: plan, p_interval: interval });
    const row = async (r: any) => (await db.pool.query("select product_key, amount::text a, billing_interval i from public.payments where tx_ref = $1", [r.tx_ref])).rows[0];
    expect(await row(await renew("advanced", "month"))).toEqual({ product_key: "advanced", a: "15.99", i: "month" });
    expect(await row(await renew("advanced", "year"))).toEqual({ product_key: "advanced", a: "159.90", i: "year" });
    // Not a personal plan, or unknown: our own record decides.
    expect(await row(await renew("team", "month"))).toEqual({ product_key: "pro", a: "7.99", i: "month" });
    expect(await row(await renew(null, null))).toEqual({ product_key: "pro", a: "7.99", i: "month" });
  });
});
