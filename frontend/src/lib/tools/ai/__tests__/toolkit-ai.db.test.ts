import { readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { estimateInputTokens, worstCaseMicroUsd } from "@/lib/ai/cost";
import type { ModelPrice } from "@/lib/ai/types";

// supabase/migrations/20270404090000_toolkit_ai.sql on an isolated scratch Postgres.
let db: AdminDb;
beforeAll(async () => { db = await AdminDb.create(); }, 180_000);
afterAll(async () => { await db.close(); });

const FEATURES = ["toolkit_pick", "toolkit_explain"];
const reserve = (u: string, feature = "toolkit_pick", micro = 30_000) =>
  db.rpc<{ ok: boolean; code: string; event_id: string }>("ai_reserve", { p_user: u, p_key: `key-${randomUUID()}`, p_feature: feature, p_model: "claude-sonnet-5-5", p_reserve_micro_usd: micro });
const commit = (event: string, error: string | null = null) => db.rpc("ai_commit", { p_event: event, p_input: 1_000, p_output: 300, p_error_code: error });
const allowance = (u: string) => db.rpc<{ limited: boolean; daily: number; used: number }>("toolkit_ai_allowance", { p_user: u });
const pro = (u: string) => db.pool.query("insert into ai_subscriptions (user_id, plan, status, current_period_start, current_period_end) values ($1, 'pro', 'active', now() - interval '1 day', now() + interval '20 days')", [u]);

describe("the Research Toolkit AI features", () => {
  it("are one model each with firm limits, affordable at their worst, on every plan", async () => {
    const p = (await db.pool.query("select * from ai_model_pricing where model_id = 'claude-sonnet-5-5' and active")).rows[0] as ModelPrice;
    for (const key of FEATURES) {
      const f = (await db.pool.query("select * from ai_features where feature_key = $1", [key])).rows[0];
      expect(f).toMatchObject({ max_iterations: 1, max_tool_calls: 0, enabled: true, model_chain: ["claude-sonnet-5-5"] });
      expect(worstCaseMicroUsd(p, Math.min(estimateInputTokens(f.max_input_chars), p.max_input_tokens), f.max_output_tokens)).toBeLessThanOrEqual(Number(f.max_op_cost_micro_usd));
      for (const plan of (await db.pool.query("select ai_features from plans")).rows) expect(plan.ai_features).toContain(key);
    }
  });

  it("gives a Free account its daily allowance from its own credits, then stops until tomorrow", async () => {
    await db.pool.query("update ai_settings set value_num = 3 where key = 'toolkit_free_daily_uses'");
    try {
      const u = await db.user();
      expect(await allowance(u)).toMatchObject({ limited: true, daily: 3, used: 0 });
      for (let i = 0; i < 3; i++) {
        const r = await reserve(u, i % 2 ? "toolkit_explain" : "toolkit_pick");
        expect(r).toMatchObject({ ok: true });
        await commit(r.event_id);
      }
      expect(await allowance(u)).toMatchObject({ used: 3 });
      expect(await reserve(u)).toMatchObject({ ok: false, code: "plan_required" });
      // Other features are untouched.
      expect(await reserve(u, "assistant_standard", 20_000)).toMatchObject({ ok: true });
      // Yesterday's uses do not count today.
      await db.pool.query("update ai_usage_events set created_at = created_at - interval '1 day' where user_id = $1 and feature_key like 'toolkit_%'", [u]);
      expect(await allowance(u)).toMatchObject({ used: 0 });
      expect(await reserve(u)).toMatchObject({ ok: true });
    } finally {
      await db.pool.query("update ai_settings set value_num = 10 where key = 'toolkit_free_daily_uses'");
    }
  });

  it("does not count a request that failed or got no answer", async () => {
    const u = await db.user();
    const a = await reserve(u);
    await db.rpc("ai_release", { p_event: a.event_id, p_error_code: "timeout" });
    const b = await reserve(u);
    await commit(b.event_id, "invalid_output");
    expect(await allowance(u)).toMatchObject({ used: 0 });
  });

  it("does not limit the paid plans", async () => {
    await db.pool.query("update ai_settings set value_num = 1 where key = 'toolkit_free_daily_uses'");
    try {
      const u = await db.user();
      await pro(u);
      expect(await allowance(u)).toMatchObject({ limited: false });
      for (let i = 0; i < 3; i++) { const r = await reserve(u); expect(r).toMatchObject({ ok: true }); await commit(r.event_id); }
    } finally {
      await db.pool.query("update ai_settings set value_num = 10 where key = 'toolkit_free_daily_uses'");
    }
  });

  it("keeps the one free literature question", async () => {
    const u = await db.user();
    expect(await db.rpc("ai_plan_allows", { p_user: u, p_feature: "assistant_literature" })).toBe(true);
  });

  it("can be run again without changing anything", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../../supabase/migrations/20270404090000_toolkit_ai.sql"), "utf8");
    await db.pool.query(sql); await db.pool.query(sql);
    for (const p of (await db.pool.query("select ai_features from plans")).rows) for (const k of FEATURES) expect(p.ai_features.filter((x: string) => x === k)).toHaveLength(1);
    expect((await db.pool.query("select value_num from ai_settings where key = 'toolkit_free_daily_uses'")).rows[0].value_num).toBe("10");
  });
});
