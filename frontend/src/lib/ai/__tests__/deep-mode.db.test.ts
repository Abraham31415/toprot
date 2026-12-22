import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { DEEP_FEATURES } from "../modes";

// Standard and Deep (migration 20270213090000): Deep rows use only the strongest model, and only paid plans have them.
let db: AdminDb;
const q = async (sql: string, p: unknown[] = []) => (await db.pool.query(sql, p)).rows;
beforeAll(async () => { db = await AdminDb.create(); }, 120_000);
afterAll(async () => { await db.close(); });

describe("Deep mode", () => {
  it("adds a Deep row for each Deep feature, strongest model only, never cheaper than Standard", async () => {
    for (const f of DEEP_FEATURES) {
      const [std] = await q("select model_chain, max_output_tokens, max_op_cost_micro_usd from public.ai_features where feature_key = $1", [f]);
      const [deep] = await q("select model_chain, max_output_tokens, max_op_cost_micro_usd from public.ai_features where feature_key = $1", [`${f}_deep`]);
      expect(deep, f).toBeTruthy();
      expect(deep.model_chain, f).toEqual(["claude-opus-5-5"]);
      expect(deep.max_output_tokens, f).toBeGreaterThanOrEqual(std.max_output_tokens);
      expect(Number(deep.max_op_cost_micro_usd), f).toBeGreaterThan(Number(std.max_op_cost_micro_usd));
    }
  });
  it("leaves Standard features unchanged and gives Deep only to paid plans", async () => {
    expect((await q("select model_chain from public.ai_features where feature_key = 'pdf_qa'"))[0].model_chain).toEqual(["claude-sonnet-5-5", "claude-haiku-5-5"]);
    const plans = await q("select plan_key, ai_features from public.plans");
    const free = plans.find((p) => p.plan_key === "free")!;
    expect(free.ai_features.some((f: string) => f.endsWith("_deep"))).toBe(false);
    const pro = plans.find((p) => p.plan_key === "pro")!;
    for (const f of DEEP_FEATURES) expect(pro.ai_features, f).toContain(`${f}_deep`);
    expect(new Set(pro.ai_features).size).toBe(pro.ai_features.length);
  });
});
