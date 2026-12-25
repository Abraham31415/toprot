import { beforeEach, describe, expect, it, vi } from "vitest";

// The approval cookie the confirm prompt sets, as runAiOperation reads it through next/headers.
let cookieValue: string | undefined;
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => (name === "toprot_ai_cost_ok" && cookieValue !== undefined ? { value: cookieValue } : undefined) }) }));

import { runAiOperation } from "@/lib/ai/run";
import { confirmCostMessage, creditsFor, parseConfirmCostCredits, parseCostApproval } from "@/lib/ai/cost-confirm";
import type { RpcClient } from "@/lib/ai/types";

// Owner's rule: when the best model would pass the per-operation cost cap, stay on it and show the higher credit cost first.

const model = (id: string, inPrice: number, outPrice: number) => ({ model_id: id, display_name: id, tier: "standard" as const,
  input_micro_per_mtok: inPrice, output_micro_per_mtok: outPrice, cache_read_micro_per_mtok: 0, cache_write_5m_micro_per_mtok: 0, cache_write_1h_micro_per_mtok: 0, max_input_tokens: 200_000 });

// 2,000 chars = 800 + 500 overhead = 1,300 input tokens; output allowance 4,000.
// Opus worst case: 1,300 x 15 + 4,000 x 75 = 319,500 micro-USD = 320 credits. Haiku: 21,300 micro-USD.
const OPUS_WORST = 319_500;
const OPUS_CREDITS = 320;

function fake(maxOpCost = 100_000): RpcClient & { reserves: { model: string; micro: number }[] } {
  const reserves: { model: string; micro: number }[] = [];
  return {
    reserves,
    async rpc(fn: string, args: Record<string, unknown> = {}) {
      if (fn === "ai_load_config") return { data: { feature: { feature_key: "protocol_review", max_output_tokens: 4000, max_input_chars: 1_000_000, max_iterations: 3, max_tool_calls: 3, max_op_cost_micro_usd: maxOpCost, enabled: true },
        models: [model("claude-opus-5-5", 15_000_000, 75_000_000), model("claude-haiku-5-5", 1_000_000, 5_000_000)], credit_value_micro_usd: 1000 }, error: null };
      if (fn === "ai_platform_month_status") return { data: { budget_micro_usd: 0, spent_micro_usd: 0 }, error: null };
      if (fn === "ai_reserve") {
        reserves.push({ model: String(args.p_model), micro: Number(args.p_reserve_micro_usd) });
        return { data: { ok: true, event_id: "e1", period_id: "p1", plan: "pro", reserved_mcr: 10 }, error: null };
      }
      if (fn === "ai_commit") return { data: { ok: true, charged_mcr: 5000, cost_micro_usd: 5000 }, error: null };
      return { data: null, error: null };
    },
  };
}

const run = (db: RpcClient, confirmedMaxCredits?: number) => runAiOperation({ db, userId: "u1", feature: "protocol_review", idempotencyKey: "key-12345678", inputChars: 2000, fundingTeamId: null, confirmedMaxCredits,
  call: async (ctx) => {
    // The guard allows the confirmed worst case, not just the feature ceiling.
    ctx.guard.addUsage({ input: 1300, output: 3000, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0, toolUsage: {}, iterations: 1 });
    return { value: ctx.model, usage: { input: 1300, output: 3000, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0, toolUsage: {}, iterations: 1 } };
  } });

beforeEach(() => { cookieValue = undefined; });

describe("large requests: confirm the higher credit cost, never downgrade", () => {
  it("asks first with the worst-case credits, and reserves and runs nothing", async () => {
    const db = fake();
    const r = await run(db);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.code).toBe("confirm_cost");
    expect(r.confirmCredits).toBe(OPUS_CREDITS);
    expect(r.message).toBe("This is a large request: about 320 credits. Run it?");
    expect(db.reserves).toEqual([]);
  });
  it("with the person's agreement, reserves the preferred model's full worst case and runs it", async () => {
    const db = fake();
    const r = await run(db, OPUS_CREDITS);
    expect(r.ok && r.model).toBe("claude-opus-5-5");
    expect(db.reserves).toEqual([{ model: "claude-opus-5-5", micro: OPUS_WORST }]);
  });
  it("asks again when the agreement covers fewer credits than the worst case", async () => {
    const db = fake();
    const r = await run(db, 100);
    expect(r.ok ? "ran" : r.code).toBe("confirm_cost");
    expect(db.reserves).toEqual([]);
  });
  it("reads the agreement from the confirm prompt's cookie when the caller passes none", async () => {
    cookieValue = "320";
    const db = fake();
    const r = await run(db);
    expect(r.ok && r.model).toBe("claude-opus-5-5");
  });
  it("ignores a cookie below the worst case or malformed", async () => {
    for (const v of ["319", "abc", "-5", ""]) {
      cookieValue = v;
      const r = await run(fake());
      expect(r.ok ? "ran" : r.code, v).toBe("confirm_cost");
    }
  });
  it("needs no agreement under the ceiling, and ignores one that was given", async () => {
    const db = fake(10_000_000);
    expect((await run(db)).ok).toBe(true);
    expect(db.reserves[0]).toEqual({ model: "claude-opus-5-5", micro: OPUS_WORST });
  });
});

describe("confirm message", () => {
  it("round-trips the credits, with thousands separators", () => {
    expect(parseConfirmCostCredits(confirmCostMessage(320))).toBe(320);
    expect(confirmCostMessage(12_500)).toBe("This is a large request: about 12,500 credits. Run it?");
    expect(parseConfirmCostCredits(confirmCostMessage(12_500))).toBe(12_500);
    expect(parseConfirmCostCredits("You don't have enough AI credits for this.")).toBeNull();
    expect(parseConfirmCostCredits(null)).toBeNull();
  });
  it("rounds credits up and parses the cookie strictly", () => {
    expect(creditsFor(319_500, 1000)).toBe(320);
    expect(creditsFor(1, 1000)).toBe(1);
    expect(parseCostApproval("320")).toBe(320);
    expect(parseCostApproval("0")).toBeNull();
    expect(parseCostApproval("3.5")).toBeNull();
    expect(parseCostApproval(undefined)).toBeNull();
  });
});
