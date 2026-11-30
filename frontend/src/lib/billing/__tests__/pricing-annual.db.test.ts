/* eslint-disable @typescript-eslint/no-explicit-any -- rows from the scratch database are untyped */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// supabase/migrations/20261201090000_pricing_credits_annual.sql against a scratch Postgres with every migration applied: launch prices,
// subscriber-only packs, annual billing with monthly credit slices, no rollover, and purchased credits outliving a subscription.
let db: AdminDb;
const h = makeHelpers(() => db);
const K = 1000;
let feature = ""; let model = "";

beforeAll(async () => {
  db = await AdminDb.create();
  await db.pool.query("update public.ai_settings set value_num = 1000000000000 where key = 'platform_daily_budget_micro_usd'");
  await db.pool.query("update public.ai_settings set value_num = 1000 where key in ('max_ops_per_minute_per_user', 'max_concurrent_ops_per_user')");
  await db.pool.query("update public.billing_settings set value_num = 1000 where key = 'max_pending_payments_per_hour'");
  feature = (await db.pool.query("select f.feature_key from public.ai_features f join public.plans p on p.plan_key = 'free' and f.feature_key = any (p.ai_features) where f.enabled order by 1 limit 1")).rows[0].feature_key;
  model = (await db.pool.query("select model_chain[1] m from public.ai_features where feature_key = $1", [feature])).rows[0].m;
}, 180_000);
afterAll(async () => { await db.close(); });

const ref = () => `toprot-${randomUUID()}`;
const n = (x: unknown) => Number(x);
const headroom = (user: string) => db.rpc<any>("ai_get_headroom", { p_user: user });
const create = (user: string, kind: "subscription" | "pack", product: string, interval?: "month" | "year") =>
  db.rpc<any>("billing_create_payment", { p_user: user, p_kind: kind, p_product: product, p_currency: "USD", p_tx_ref: ref(), p_provider: "dodo", ...(interval ? { p_interval: interval } : {}) });
const fulfil = (txRef: string, amount: number) =>
  db.rpc<any>("billing_fulfill_payment", { p_tx_ref: txRef, p_provider_txn: `pay_${randomUUID().slice(0, 12)}`, p_provider_status: "successful", p_amount: amount, p_currency: "USD", p_method: "card", p_event_key: null });
async function buy(user: string, kind: "subscription" | "pack", product: string, interval?: "month" | "year") {
  const c = await create(user, kind, product, interval);
  expect(c.ok, JSON.stringify(c)).toBe(true);
  expect((await fulfil(c.tx_ref, n(c.amount))).ok).toBe(true);
  return c;
}
/** Spends about `credits` credits through the real reserve/commit path. */
async function spend(user: string) {
  const r = await db.rpc<any>("ai_reserve", { p_user: user, p_key: ref(), p_feature: feature, p_model: model, p_reserve_micro_usd: 20000 });
  expect(r.ok, JSON.stringify(r)).toBe(true);
  expect((await db.rpc<any>("ai_commit", { p_event: r.event_id, p_input: 1000, p_output: 200 })).ok).toBe(true);
}
/** Moves a subscription's whole paid period into the past by the given SQL interval, as if that much time had gone by. */
const age = (user: string, by: string) =>
  db.pool.query(`update public.ai_subscriptions set current_period_start = current_period_start - $2::interval, current_period_end = current_period_end - $2::interval where user_id = $1`, [user, by]);

describe("launch prices", () => {
  it("stores the plan, annual and pack prices as rows", async () => {
    const rows = (await db.pool.query("select kind, product_key, amount::text a from public.billing_prices where currency = 'USD' and active")).rows;
    const price = (kind: string, key: string) => rows.find((r) => r.kind === kind && r.product_key === key)?.a;
    expect([price("plan", "pro"), price("plan", "advanced"), price("plan", "team")]).toEqual(["7.99", "15.99", "29.99"]);
    expect([price("plan_annual", "pro"), price("plan_annual", "advanced"), price("plan_annual", "team")]).toEqual(["79.90", "159.90", "299.90"]);
    expect((await db.pool.query("select pack_key, credits, expiry_days from public.credit_packs where active order by sort")).rows).toEqual([
      { pack_key: "mini_500", credits: 500, expiry_days: 365 }, { pack_key: "standard_2000", credits: 2000, expiry_days: 365 },
      { pack_key: "boost_5000", credits: 5000, expiry_days: 365 }, { pack_key: "power_10000", credits: 10000, expiry_days: 365 }]);
    expect([price("pack", "mini_500"), price("pack", "standard_2000"), price("pack", "boost_5000"), price("pack", "power_10000")]).toEqual(["2.99", "9.99", "22.99", "42.99"]);
    // Retired packs stay for payment history but cannot be bought.
    expect(n((await db.pool.query("select count(*) c from public.credit_packs where pack_key like 'credits_%' and active")).rows[0].c)).toBe(0);
    const plans = Object.fromEntries((await db.pool.query("select plan_key, monthly_credits, intro_credits, active from public.plans")).rows.map((r) => [r.plan_key, r]));
    expect(plans.free).toMatchObject({ intro_credits: 150, monthly_credits: 0 });
    expect(plans.pro).toMatchObject({ monthly_credits: 2000, active: true });
    expect(plans.advanced).toMatchObject({ monthly_credits: 5000, active: false });
    expect(plans.team).toMatchObject({ monthly_credits: 9000, active: false });
    expect(n(await db.rpc("team_monthly_allowance_mcr", { p_seats: 3 }))).toBe(9000 * K);
  });

  it("prices every pack credit above every plan credit, monthly or annual", async () => {
    const plan = (await db.pool.query(`select b.amount / (p.monthly_credits * case when b.kind = 'plan_annual' then 12 else 1 end) per from public.billing_prices b
      join public.plans p on p.plan_key = b.product_key where b.kind in ('plan', 'plan_annual') and b.active and b.currency = 'USD' and p.monthly_credits > 0`)).rows.map((r) => n(r.per));
    const pack = (await db.pool.query(`select b.amount / k.credits per from public.billing_prices b join public.credit_packs k on k.pack_key = b.product_key
      where b.kind = 'pack' and b.active and k.active and b.currency = 'USD'`)).rows.map((r) => n(r.per));
    expect(plan.length).toBe(6);
    expect(pack.length).toBe(4);
    expect(Math.min(...pack)).toBeGreaterThan(Math.max(...plan));
  });
});

describe("monthly credit slices", () => {
  const slice = async (start: string, end: string, now: string) =>
    (await db.pool.query("select o_start::text s, o_end::text e from public.billing_credit_slice($1::timestamptz, $2::timestamptz, $3::timestamptz)", [start, end, now])).rows[0];
  it("cuts a year into calendar-month slices from the start, ending at the period end", async () => {
    await db.pool.query("set timezone = 'UTC'");
    expect(await slice("2027-01-15 09:00Z", "2028-01-15 09:00Z", "2027-01-20 00:00Z")).toEqual({ s: "2027-01-15 09:00:00+00", e: "2027-02-15 09:00:00+00" });
    expect(await slice("2027-01-15 09:00Z", "2028-01-15 09:00Z", "2027-02-15 09:00Z")).toEqual({ s: "2027-02-15 09:00:00+00", e: "2027-03-15 09:00:00+00" });
    expect(await slice("2027-01-15 09:00Z", "2028-01-15 09:00Z", "2027-12-31 00:00Z")).toEqual({ s: "2027-12-15 09:00:00+00", e: "2028-01-15 09:00:00+00" });
    // Month ends: 31 January plus one month is 28 February, and plus two months is 31 March.
    expect(await slice("2027-01-31 00:00Z", "2028-01-31 00:00Z", "2027-02-27 12:00Z")).toEqual({ s: "2027-01-31 00:00:00+00", e: "2027-02-28 00:00:00+00" });
    expect(await slice("2027-01-31 00:00Z", "2028-01-31 00:00Z", "2027-03-15 00:00Z")).toEqual({ s: "2027-02-28 00:00:00+00", e: "2027-03-31 00:00:00+00" });
    // A monthly subscription is a single slice.
    expect(await slice("2027-05-01 00:00Z", "2027-06-01 00:00Z", "2027-05-31 23:00Z")).toEqual({ s: "2027-05-01 00:00:00+00", e: "2027-06-01 00:00:00+00" });
  });
});

describe("annual billing", () => {
  it("charges the annual price, pays for a year, and grants 2,000 credits each month with no rollover", async () => {
    const u = await h.person("Annual");
    const c = await buy(u.id, "subscription", "pro", "year");
    expect(n(c.amount)).toBeCloseTo(79.9, 2);
    const sub = (await db.pool.query("select billing_interval, round(extract(epoch from current_period_end - current_period_start) / 86400) d from public.ai_subscriptions where user_id = $1", [u.id])).rows[0];
    expect(sub.billing_interval).toBe("year");
    expect(n(sub.d)).toBeGreaterThanOrEqual(365);

    let hr = await headroom(u.id);
    expect(hr.plan_key).toBe("pro");
    expect(n(hr.allowance_mcr)).toBe(2000 * K);
    await spend(u.id);
    hr = await headroom(u.id);
    expect(n(hr.used_mcr)).toBeGreaterThan(0);
    const firstEnd = new Date(hr.period_end).getTime();
    expect(firstEnd - Date.now()).toBeLessThan(32 * 86400_000);

    // A month and a day later: a fresh 2,000, nothing carried over, still the same paid year.
    await age(u.id, "1 month 1 day");
    hr = await headroom(u.id);
    expect(n(hr.allowance_mcr)).toBe(2000 * K);
    expect(n(hr.used_mcr)).toBe(0);
    expect(n(hr.subscription_available_mcr)).toBe(2000 * K);
    await spend(u.id);
    expect(n((await db.pool.query("select count(*) c from public.ai_credit_periods where user_id = $1 and kind = 'pro'", [u.id])).rows[0].c)).toBe(2);

    // Eleven months on, the last slice ends with the paid year.
    await age(u.id, "10 months");
    hr = await headroom(u.id);
    expect(n(hr.allowance_mcr)).toBe(2000 * K);
    const end = (await db.pool.query("select current_period_end e from public.ai_subscriptions where user_id = $1", [u.id])).rows[0].e as Date;
    expect(new Date(hr.period_end).getTime()).toBe(end.getTime());
  });

  it("renews an annual subscription at the annual price", async () => {
    const u = await h.person("AnnualRenew");
    await buy(u.id, "subscription", "pro", "year");
    await db.pool.query("update public.ai_subscriptions set provider = 'dodo', provider_subscription_id = $2 where user_id = $1", [u.id, `sub_${u.id.slice(0, 8)}`]);
    const r = await db.rpc<any>("billing_start_renewal_payment", { p_provider: "dodo", p_provider_subscription_id: `sub_${u.id.slice(0, 8)}`, p_provider_payment_id: `pay_${randomUUID().slice(0, 10)}` });
    expect(r.ok).toBe(true);
    const pay = (await db.pool.query("select amount::text a, billing_interval i from public.payments where tx_ref = $1", [r.tx_ref])).rows[0];
    expect(pay).toEqual({ a: "79.90", i: "year" });
  });

  it("keeps Advanced and Team annual off sale, and refuses an annual credit pack", async () => {
    const u = await h.person("AnnualRules");
    expect((await create(u.id, "subscription", "advanced", "year")).code).toBe("unknown_product");
    expect((await create(u.id, "subscription", "team", "year")).code).toBe("unknown_product");
    await buy(u.id, "subscription", "pro");
    expect((await create(u.id, "pack", "mini_500", "year")).code).toBe("invalid_request");
    expect((await create(u.id, "subscription", "pro", "week" as never)).code).toBe("invalid_request");
  });

  it("monthly subscriptions behave as before", async () => {
    const u = await h.person("Monthly");
    const c = await buy(u.id, "subscription", "pro");
    expect(n(c.amount)).toBeCloseTo(7.99, 2);
    const sub = (await db.pool.query("select billing_interval, round(extract(epoch from current_period_end - current_period_start) / 86400) d from public.ai_subscriptions where user_id = $1", [u.id])).rows[0];
    expect(sub.billing_interval).toBe("month");
    expect(n(sub.d)).toBeLessThanOrEqual(31);
    expect(n((await headroom(u.id)).allowance_mcr)).toBe(2000 * K);
  });
});

describe("purchased credits", () => {
  it("are for subscribers only, are spent after plan credits, and stay usable for 12 months after the subscription ends", async () => {
    const u = await h.person("PackLife");
    expect((await create(u.id, "pack", "mini_500")).code).toBe("subscription_required");
    await buy(u.id, "subscription", "pro");
    await buy(u.id, "pack", "mini_500");
    await spend(u.id);
    let hr = await headroom(u.id);
    expect(n(hr.purchased_available_mcr)).toBe(500 * K);
    expect(n(hr.subscription_available_mcr)).toBeLessThan(2000 * K);
    const lot = (await db.pool.query("select round(extract(epoch from expires_at - now()) / 86400) d from public.ai_credit_lots where user_id = $1", [u.id])).rows[0];
    expect(n(lot.d)).toBe(365);

    // The subscription lapses: the person is back on Free (introductory credits) and keeps the 500 purchased credits.
    await db.pool.query("update public.ai_subscriptions set current_period_start = now() - interval '40 days', current_period_end = now() - interval '1 second' where user_id = $1", [u.id]);
    hr = await headroom(u.id);
    expect(hr.plan_key).toBe("free");
    expect(n(hr.purchased_available_mcr)).toBe(500 * K);
    // Free credits first; then the lot carries on once those run out.
    await db.pool.query("update public.ai_credit_periods set used_mcr = allowance_mcr where user_id = $1 and kind = 'intro'", [u.id]);
    await db.pool.query("insert into public.ai_credit_periods (user_id, kind, period_start, allowance_mcr, used_mcr) values ($1, 'intro', '1970-01-01', 150000, 150000) on conflict do nothing", [u.id]);
    await spend(u.id);
    hr = await headroom(u.id);
    expect(n(hr.purchased_available_mcr)).toBeLessThan(500 * K);
  });
});
