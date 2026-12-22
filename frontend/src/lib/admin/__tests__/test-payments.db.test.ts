import { readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "./db-harness";

// Migration 20270209090000: test payments are marked, not deleted, and every admin figure leaves them out.
const MIGRATION = path.resolve(__dirname, "../../../../../supabase/migrations/20270209090000_test_payments.sql");

let db: AdminDb;
let owner: string;
let buyer: string;
const range = { p_from: new Date(Date.now() - 30 * 86400_000).toISOString(), p_to: new Date(Date.now() + 3600_000).toISOString() };

async function pay(amount: number, isTest: boolean) {
  const r = await db.pool.query(
    `insert into public.payments (user_id, provider, tx_ref, kind, product_key, amount, currency, status, created_at, fulfilled_at, is_test)
     values ($1, 'dodo', $2, 'subscription', 'pro', $3, 'USD', 'succeeded', now(), now(), $4) returning id`,
    [buyer, `tx-${randomUUID()}`, amount, isTest],
  );
  return r.rows[0].id as string;
}

beforeAll(async () => {
  db = await AdminDb.create();
  owner = await db.admin("owner");
  buyer = await db.user("buyer@test.local");
}, 120_000);
afterAll(async () => { await db.close(); });

describe("test payments", () => {
  it("runs twice without error and marks payments made before Dec 22 as tests", async () => {
    const old = await db.pool.query(
      `insert into public.payments (user_id, provider, tx_ref, kind, product_key, amount, currency, status, created_at, fulfilled_at)
       values ($1, 'dodo', $2, 'pack', 'small', 5, 'USD', 'succeeded', '2026-12-01', '2026-12-01') returning id`, [buyer, `tx-${randomUUID()}`]);
    const sql = readFileSync(MIGRATION, "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
    const r = await db.pool.query("select is_test from public.payments where id = $1", [old.rows[0].id]);
    expect(r.rows[0].is_test).toBe(true);
  });

  it("leaves test payments out of revenue and the overview, and lists them with the test mark", async () => {
    const before = await db.rpc("admin_revenue", { p_actor: owner, ...range });
    await pay(10, false);
    const testId = await pay(4321.77, true);
    const after = await db.rpc("admin_revenue", { p_actor: owner, ...range });
    expect(Number(after.usd.gross) - Number(before.usd.gross)).toBeCloseTo(10);
    const overview = await db.rpc("admin_overview", { p_actor: owner, ...range });
    expect(JSON.stringify(overview)).not.toContain("4321.77");
    const list = await db.rpc("admin_payments_page", { p_actor: owner, ...range, p_limit: 100 });
    expect(list.rows.find((p: { id: string }) => p.id === testId)?.is_test).toBe(true);
    const detail = await db.rpc("admin_user_detail", { p_actor: owner, p_user: buyer });
    expect(detail.payments.find((p: { id: string }) => p.id === testId)?.is_test).toBe(true);
  });

  it("leaves plans paid only with test payments, and credits bought with them, out of the admin figures", async () => {
    const sub = (user: string) => db.pool.query(
      `insert into public.ai_subscriptions (user_id, plan, status, current_period_start, current_period_end, provider, provider_subscription_id, cancel_at_period_end)
       values ($1, 'pro', 'active', now() - interval '5 days', now() + interval '25 days', 'dodo', $2, false)`, [user, `sub_${randomUUID().slice(0, 8)}`]);
    const before = await db.rpc("admin_overview", { p_actor: owner, ...range });
    const beforeSubs = await db.rpc("admin_subscriptions", { p_actor: owner, ...range });
    // A plan paid only with a test payment: left out.
    const tester = await db.user("tester@test.local");
    const t = await db.pool.query(
      `insert into public.payments (user_id, provider, tx_ref, kind, product_key, amount, currency, status, created_at, fulfilled_at, is_test)
       values ($1, 'dodo', $2, 'subscription', 'pro', 7.99, 'USD', 'succeeded', now(), now(), true) returning id`, [tester, `tx-${randomUUID()}`]);
    await sub(tester);
    await db.pool.query("insert into public.ai_credit_lots (user_id, source, payment_id, credits_mcr, expires_at) values ($1, 'purchase', $2, 777000, now() + interval '30 days')", [tester, t.rows[0].id]);
    // A plan with no payment at all (granted): still counted, as before.
    const granted = await db.user("granted@test.local");
    await sub(granted);
    const after = await db.rpc("admin_overview", { p_actor: owner, ...range });
    const afterSubs = await db.rpc("admin_subscriptions", { p_actor: owner, ...range });
    expect(Number(JSON.stringify(after).match(/"paying":(\d+)/)?.[1]) - Number(JSON.stringify(before).match(/"paying":(\d+)/)?.[1])).toBe(1);
    expect(Number(afterSubs.active_paid ?? afterSubs.summary?.active_paid) - Number(beforeSubs.active_paid ?? beforeSubs.summary?.active_paid)).toBe(1);
    const credits = await db.rpc("admin_credits", { p_actor: owner });
    expect(JSON.stringify(credits)).not.toContain("777");
    // Nobody's plan changes: the test-paid plan is still active.
    const still = await db.pool.query("select status from public.ai_subscriptions where user_id = $1", [tester]);
    expect(still.rows[0].status).toBe("active");
  });

  it("keeps the real-payments view away from the browser roles", async () => {
    for (const v of ["payments_live", "ai_subscriptions_live", "team_subscriptions_live", "ai_credit_lots_live"]) {
      await expect(db.asRole("authenticated", buyer, `select count(*) from public.${v}`)).rejects.toThrow(/permission denied/);
    }
  });
});
