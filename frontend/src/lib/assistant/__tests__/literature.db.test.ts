import { readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { estimateInputTokens, worstCaseMicroUsd } from "@/lib/ai/cost";
import type { ModelPrice } from "@/lib/ai/types";

// supabase/migrations/20270330090000_assistant_literature.sql on an isolated scratch Postgres.
let db: AdminDb;
beforeAll(async () => { db = await AdminDb.create(); }, 180_000);
afterAll(async () => { await db.close(); });

describe("the assistant_literature feature", () => {
  it("is one model with firm limits, affordable for a full first pass, on paid plans only", async () => {
    const f = (await db.pool.query("select * from ai_features where feature_key = 'assistant_literature'")).rows[0];
    expect(f).toMatchObject({ max_iterations: 6, max_tool_calls: 8, enabled: true, model_chain: ["claude-sonnet-5-5"] });
    const p = (await db.pool.query("select * from ai_model_pricing where model_id = 'claude-sonnet-5-5' and active")).rows[0] as ModelPrice;
    expect(worstCaseMicroUsd(p, Math.min(estimateInputTokens(f.max_input_chars), p.max_input_tokens), f.max_output_tokens)).toBeLessThanOrEqual(Number(f.max_op_cost_micro_usd));
    for (const plan of (await db.pool.query("select is_paid, ai_features from plans")).rows) expect(plan.ai_features.includes("assistant_literature")).toBe(plan.is_paid);
  });
  it("can be run again without changing anything", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270330090000_assistant_literature.sql"), "utf8");
    await db.pool.query(sql); await db.pool.query(sql);
    for (const p of (await db.pool.query("select ai_features from plans where is_paid")).rows) expect(p.ai_features.filter((x: string) => x === "assistant_literature")).toHaveLength(1);
  });
});

// supabase/migrations/20270401090000_free_literature_question.sql
describe("one free question on the Free plan", () => {
  const access = (u: string) => db.rpc<string>("assistant_literature_access", { p_user: u });
  const reserve = (u: string, micro = 150_000, feature = "assistant_literature") =>
    db.rpc<{ ok: boolean; code: string; event_id: string }>("ai_reserve", { p_user: u, p_key: `key-${randomUUID()}`, p_feature: feature, p_model: "claude-sonnet-5-5", p_reserve_micro_usd: micro });
  const commit = (event: string, error: string | null = null) => db.rpc<{ charged_mcr: number }>("ai_commit", { p_event: event, p_input: 10_000, p_output: 4_000, p_error_code: error });
  const pro = async (u: string) => { await db.pool.query("insert into ai_subscriptions (user_id, plan, status, current_period_start, current_period_end) values ($1, 'pro', 'active', now() - interval '1 day', now() + interval '20 days')", [u]); };

  it("answers one question from the account's own credits, then needs a paid plan", async () => {
    const u = await db.user();
    expect(await access(u)).toBe("free");
    const r = await reserve(u);
    expect(r).toMatchObject({ ok: true });
    expect(await access(u)).toBe("used");
    expect(Number((await commit(r.event_id)).charged_mcr)).toBe(60_000);
    expect(await access(u)).toBe("used");
    expect(await reserve(u, 20_000)).toMatchObject({ ok: false, code: "plan_required" });
    const left = await db.rpc<{ available_mcr: number }>("ai_get_headroom", { p_user: u });
    expect(Number(left.available_mcr)).toBe(90_000);
    // The eleven tasks still work with what is left.
    expect(await reserve(u, 20_000, "assistant_standard")).toMatchObject({ ok: true });
  });
  it("is the reason the hold is lowered: the full worst case is refused", async () => {
    expect(await reserve(await db.user(), 261_000)).toMatchObject({ ok: false, code: "insufficient_credits" });
  });
  it("does not count a question that got no answer", async () => {
    const u = await db.user(), a = await reserve(u);
    await db.rpc("ai_release", { p_event: a.event_id, p_error_code: "timeout" });
    expect(await access(u)).toBe("free");
    const b = await reserve(u);
    await commit(b.event_id, "refused");
    expect(await access(u)).toBe("free");
  });
  it("gives one, not two, when two are sent together", async () => {
    const u = await db.user(), both = await Promise.all([reserve(u), reserve(u)]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
  });
  it("does not count what a team paid for", async () => {
    const u = await db.user(), r = await reserve(u);
    await commit(r.event_id);
    await db.pool.query("update ai_usage_events set funding_source = 'team' where id = $1", [r.event_id]);
    expect(await access(u)).toBe("free");
  });
  it("leaves the paid plans and every other paid feature as they were", async () => {
    const paid = await db.user(), free = await db.user();
    await pro(paid);
    expect(await access(paid)).toBe("plan");
    for (let i = 0; i < 2; i++) { const r = await reserve(paid, 261_000); expect(r).toMatchObject({ ok: true }); await commit(r.event_id); }
    for (const { feature_key } of (await db.pool.query("select feature_key from ai_features")).rows) {
      const onFree = (await db.pool.query("select $1 = any (ai_features) as y from plans where plan_key = 'free'", [feature_key])).rows[0].y as boolean;
      expect(await db.rpc("ai_plan_allows", { p_user: free, p_feature: feature_key }), feature_key).toBe(onFree || feature_key === "assistant_literature");
    }
  });
  it("can be run again, and only the server may call it", async () => {
    await db.pool.query(readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270401090000_free_literature_question.sql"), "utf8"));
    for (const fn of ["assistant_literature_access(uuid)", "ai_plan_allows(uuid, text)"]) {
      const who = (await db.pool.query("select r, has_function_privilege(r, $1, 'execute') as may from unnest(array['anon', 'authenticated', 'service_role']) r", [`public.${fn}`])).rows;
      expect(Object.fromEntries(who.map((w) => [w.r, w.may])), fn).toEqual({ anon: false, authenticated: false, service_role: true });
    }
  });
});
