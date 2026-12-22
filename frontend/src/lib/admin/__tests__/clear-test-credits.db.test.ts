import { readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "./db-harness";

// Migration 20270210090000: credits bought with test payments leave the buyer's balance, and AI Credits leaves test credits out.
const MIGRATION = path.resolve(__dirname, "../../../../../supabase/migrations/20270210090000_clear_test_credits.sql");

let db: AdminDb;
let owner: string;

async function payment(user: string, kind: "pack" | "subscription", isTest: boolean) {
  const r = await db.pool.query(
    `insert into public.payments (user_id, provider, tx_ref, kind, product_key, amount, currency, status, created_at, fulfilled_at, is_test)
     values ($1, 'dodo', $2, $3, 'pro', 7.99, 'USD', 'succeeded', now(), now(), $4) returning id`,
    [user, `tx-${randomUUID()}`, kind, isTest],
  );
  return r.rows[0].id as string;
}
async function lot(user: string, paymentId: string | null, credits: number, source = "purchase") {
  const r = await db.pool.query(
    "insert into public.ai_credit_lots (user_id, source, payment_id, credits_mcr, used_mcr, expires_at) values ($1, $2, $3, $4, $5, now() + interval '30 days') returning id",
    [user, source, paymentId, credits * 1000, 0],
  );
  return r.rows[0].id as string;
}
const open = async (id: string) => (await db.pool.query("select expired_at from public.ai_credit_lots where id = $1", [id])).rows[0].expired_at === null;

beforeAll(async () => {
  db = await AdminDb.create();
  owner = await db.admin("owner");
}, 120_000);
afterAll(async () => { await db.close(); });

describe("clear test credits", () => {
  it("closes test-bought lots only, records the removal, and is safe to run twice", async () => {
    const me = await db.user("me@test.local");
    const testLot = await lot(me, await payment(me, "pack", true), 500);
    await db.pool.query("update public.ai_credit_lots set used_mcr = 120000 where id = $1", [testLot]);
    const liveLot = await lot(me, await payment(me, "pack", false), 2000);
    const grant = await lot(me, null, 300, "grant");
    const sql = readFileSync(MIGRATION, "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
    expect(await open(testLot)).toBe(false);
    expect(await open(liveLot)).toBe(true);
    expect(await open(grant)).toBe(true);
    const tx = await db.pool.query("select kind, amount_mcr from public.ai_credit_transactions where lot_id = $1", [testLot]);
    expect(tx.rows).toEqual([{ kind: "adjustment", amount_mcr: "-380000" }]);
  });

  it("leaves a lot that a running request holds for the next run", async () => {
    const busy = await db.user("busy@test.local");
    const id = await lot(busy, await payment(busy, "pack", true), 100);
    await db.pool.query("update public.ai_credit_lots set reserved_mcr = 1000 where id = $1", [id]);
    await db.pool.query(readFileSync(MIGRATION, "utf8"));
    expect(await open(id)).toBe(true);
  });

  it("leaves monthly credits of test-paid plans out of AI Credits, and keeps the plan's credits for the user", async () => {
    const before = await db.rpc("admin_credits", { p_actor: owner });
    const tester = await db.user("tester@test.local");
    await payment(tester, "subscription", true);
    await db.pool.query("insert into public.ai_credit_periods (user_id, kind, period_start, allowance_mcr) values ($1, 'pro', now() - interval '1 day', 4567000)", [tester]);
    const real = await db.user("real@test.local");
    await payment(real, "subscription", false);
    await db.pool.query("insert into public.ai_credit_periods (user_id, kind, period_start, allowance_mcr) values ($1, 'pro', now() - interval '1 day', 3000000)", [real]);
    const after = await db.rpc("admin_credits", { p_actor: owner });
    expect(Number(after.allocated.subscription_credits) - Number(before.allocated.subscription_credits)).toBe(3000);
    expect(Number(after.available.subscription) - Number(before.available.subscription)).toBe(3000);
    const period = await db.pool.query("select allowance_mcr from public.ai_credit_periods where user_id = $1", [tester]);
    expect(period.rows[0].allowance_mcr).toBe("4567000");
  });

  it("keeps the new view away from the browser roles", async () => {
    const someone = await db.user("someone@test.local");
    await expect(db.asRole("authenticated", someone, "select count(*) from public.ai_credit_periods_live")).rejects.toThrow(/permission denied/);
  });
});
