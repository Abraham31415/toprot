import { readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "./db-harness";

// Migration 20270206090000: test payments are marked, not deleted, and every admin figure leaves them out.
const MIGRATION = path.resolve(__dirname, "../../../../../supabase/migrations/20270206090000_test_payments.sql");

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

  it("keeps the real-payments view away from the browser roles", async () => {
    await expect(db.asRole("authenticated", buyer, "select count(*) from public.payments_live")).rejects.toThrow(/permission denied/);
  });
});
