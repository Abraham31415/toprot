/* eslint-disable @typescript-eslint/no-explicit-any -- rows from the database reports are untyped JSON and are only read field by field */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "./db-harness";

// Ad campaign results (migration 20270327090000_ad_campaign_results.sql): sign-ups and verified payments per campaign, spend typed by
// an administrator, one account's source, and pruning that keeps the sign-up sources of existing accounts.

let db: AdminDb;
let owner: string;
let viewer: string;
let paid: string;
let free: string;
let refunded: string;
let tester: string;
let social: string;

async function credit(user: string, source: string | null, campaign: string | null, referrer: string | null = null, medium: string | null = "cpc") {
  await db.pool.query("insert into public.product_events (event, user_id, authenticated, utm_source, utm_medium, utm_campaign, referrer_host) values ('signup_attribution', $1, true, $2, $3, $4, $5)", [user, source, medium, campaign, referrer]);
}
async function pay(user: string, amount: number, status: string, isTest = false, currency = "USD") {
  await db.pool.query(
    `insert into public.payments (user_id, provider, tx_ref, kind, product_key, amount, currency, status, created_at, fulfilled_at, is_test)
     values ($1, 'dodo', $2, 'subscription', 'pro', $3, $4, $5, now(), now(), $6)`, [user, `tx-${randomUUID()}`, amount, currency, status, isTest]);
}
const camp = (r: any, source: string, campaign: string) => r.campaigns.find((c: any) => c.source === source && c.campaign === campaign);

beforeAll(async () => {
  db = await AdminDb.create();
  owner = await db.admin("owner");
  viewer = await db.admin("viewer");
  await db.pool.query("insert into public.product_events (event, path, created_at) values ('page_view', '/', now() - interval '2 days')");
  [paid, free, refunded, tester, social] = await Promise.all(["paid", "free", "refunded", "tester", "social"].map((n) => db.user(`${n}@test.local`)));
  for (const u of [paid, free, refunded, tester]) await credit(u, "google", "ea-test");
  await credit(social, null, null, "linkedin.com", null);
  await pay(paid, 12, "succeeded");
  await pay(paid, 3, "succeeded");
  await pay(refunded, 12, "refunded");
  await pay(tester, 12, "succeeded", true);
  await db.user("direct@test.local");
}, 120_000);
afterAll(async () => { await db.close(); });

describe("campaign results", () => {
  it("counts sign-ups and only verified, unrefunded, real payments", async () => {
    const r = await db.rpc("admin_ad_campaigns", { p_actor: viewer });
    const g = camp(r, "google", "ea-test");
    expect(g).toMatchObject({ signups: 4, paying_users: 1, payments: 2, medium: "cpc", spend_usd: null });
    expect(Number(g.paid.USD)).toBe(15);
    expect(camp(r, "linkedin.com", "(none)")).toMatchObject({ signups: 1, paying_users: 0 });
    expect(r.no_source).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(r)).not.toMatch(/@test\.local/);
  });
  it("lets a writing administrator enter and clear spend, with an audit entry, and refuses a read-only one", async () => {
    await db.rpcFails("admin_set_ad_spend", { p_actor: viewer, p_source: "google", p_campaign: "ea-test", p_spend_usd: 50 }, "read_only_admin");
    await db.rpcFails("admin_set_ad_spend", { p_actor: owner, p_source: "google", p_campaign: "ea-test", p_spend_usd: -1 }, "invalid_value");
    await db.rpcFails("admin_set_ad_spend", { p_actor: owner, p_source: "<x>", p_campaign: "ea-test", p_spend_usd: 1 }, "invalid_value");
    await db.rpc("admin_set_ad_spend", { p_actor: owner, p_source: "Google", p_campaign: "EA-Test", p_spend_usd: 50 });
    await db.rpc("admin_set_ad_spend", { p_actor: owner, p_source: "google", p_campaign: "not-started", p_spend_usd: 5 });
    let r = await db.rpc("admin_ad_campaigns", { p_actor: owner });
    expect(Number(camp(r, "google", "ea-test").spend_usd)).toBe(50);
    expect(camp(r, "google", "not-started")).toMatchObject({ signups: 0, paying_users: 0 });
    await db.rpc("admin_set_ad_spend", { p_actor: owner, p_source: "google", p_campaign: "not-started", p_spend_usd: null });
    r = await db.rpc("admin_ad_campaigns", { p_actor: owner });
    expect(camp(r, "google", "not-started")).toBeUndefined();
    const audit = (await db.pool.query("select action, target_id from public.admin_audit_log where action like 'ad_spend.%' order by id")).rows;
    expect(audit.map((a) => a.action)).toEqual(["ad_spend.set", "ad_spend.set", "ad_spend.clear"]);
    expect(audit[0].target_id).toBe("google / ea-test");
  });
  it("shows one account's source, and nothing to someone who is not an administrator", async () => {
    expect(await db.rpc("admin_user_source", { p_actor: owner, p_user: paid })).toMatchObject({ source: "google", campaign: "ea-test", medium: "cpc" });
    expect(await db.rpc("admin_user_source", { p_actor: owner, p_user: social })).toMatchObject({ source: null, referrer: "linkedin.com" });
    await db.rpcFails("admin_user_source", { p_actor: paid, p_user: paid }, "not_admin");
    await db.rpcFails("admin_ad_campaigns", { p_actor: paid }, "not_admin");
    await expect(db.asRole("authenticated", paid, "select * from public.ad_campaign_spend")).rejects.toThrow();
  });
  it("keeps existing accounts' sign-up sources when old events are pruned", async () => {
    await db.pool.query("update public.product_events set created_at = now() - interval '500 days'");
    await db.rpc("analytics_prune", { p_days: 400 });
    const left = (await db.pool.query("select event from public.product_events")).rows.map((x) => x.event);
    expect(left.filter((e) => e === "signup_attribution")).toHaveLength(5);
    expect(left).not.toContain("page_view");
  });
});
