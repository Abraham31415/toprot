import { readFileSync } from "node:fs";
import path from "node:path";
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
