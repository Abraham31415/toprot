import { describe, expect, it } from "vitest";
import { runAiOperation } from "@/lib/ai/run";
import type { RpcClient } from "@/lib/ai/types";

// Regression: the owner's rule is "no auto-downgrade of models" (lib/ai/modes.ts: "Nothing ever switches to a cheaper model by itself").
// runAiOperation used to walk the feature's model chain and, when credits or the platform budget could not cover the preferred model,
// silently run a cheaper one. It now reserves the preferred model only and refuses otherwise.

const model = (id: string, inPrice: number, outPrice: number, maxInput = 200_000) => ({ model_id: id, display_name: id, tier: "standard" as const,
  input_micro_per_mtok: inPrice, output_micro_per_mtok: outPrice, cache_read_micro_per_mtok: 0, cache_write_5m_micro_per_mtok: 0, cache_write_1h_micro_per_mtok: 0, max_input_tokens: maxInput });

function fake(opts: { refuse?: "insufficient_credits" | "platform_budget_exceeded"; maxOpCost?: number; opusMaxInput?: number } = {}): RpcClient & { reserved: string[] } {
  const reserved: string[] = [];
  return {
    reserved,
    async rpc(fn: string, args: Record<string, unknown> = {}) {
      if (fn === "ai_load_config") return { data: { feature: { feature_key: "protocol_review", max_output_tokens: 4000, max_input_chars: 1_000_000, max_iterations: 3, max_tool_calls: 3, max_op_cost_micro_usd: opts.maxOpCost ?? 10_000_000, enabled: true },
        models: [model("claude-opus-5-5", 15_000_000, 75_000_000, opts.opusMaxInput), model("claude-haiku-5-5", 1_000_000, 5_000_000)], credit_value_micro_usd: 1000 }, error: null };
      if (fn === "ai_platform_month_status") return { data: { budget_micro_usd: 0, spent_micro_usd: 0 }, error: null };
      if (fn === "ai_reserve") {
        reserved.push(String(args.p_model));
        // Enough for Haiku's worst case, not for Opus's.
        return { data: args.p_model === "claude-opus-5-5" && opts.refuse ? { ok: false, code: opts.refuse } : { ok: true, event_id: "e1", period_id: "p1", plan: "pro", reserved_mcr: 10 }, error: null };
      }
      if (fn === "ai_commit") return { data: { ok: true, charged_mcr: 5, cost_micro_usd: 5 }, error: null };
      return { data: null, error: null };
    },
  };
}

const run = (db: RpcClient, inputChars = 2000) => runAiOperation({ db, userId: "u1", feature: "protocol_review", idempotencyKey: "key-12345678", inputChars, fundingTeamId: null,
  call: async (ctx) => ({ value: ctx.model, usage: { input: 10, output: 10, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0, toolUsage: {}, iterations: 1 } }) });

describe("no automatic model downgrade", () => {
  it("refuses with insufficient_credits when credits only cover a cheaper model", async () => {
    const db = fake({ refuse: "insufficient_credits" });
    const r = await run(db);
    expect(r.ok ? r.model : r.code).toBe("insufficient_credits");
    expect(db.reserved).toEqual(["claude-opus-5-5"]);
  });
  it("refuses with platform_budget_exceeded when the platform budget only covers a cheaper model", async () => {
    const db = fake({ refuse: "platform_budget_exceeded" });
    const r = await run(db);
    expect(r.ok ? r.model : r.code).toBe("platform_budget_exceeded");
    expect(db.reserved).toEqual(["claude-opus-5-5"]);
  });
  it("runs the preferred model when it can be afforded", async () => {
    const db = fake();
    const r = await run(db);
    expect(r.ok && r.model).toBe("claude-opus-5-5");
  });
  it("never runs a cheaper model when the preferred one is over the per-operation ceiling: it asks first", async () => {
    const db = fake({ maxOpCost: 100_000 }); // Opus's worst case (~320k micro-USD) is over it, Haiku's (~21k) is not
    const r = await run(db);
    expect(r.ok ? r.model : r.code).toBe("confirm_cost");
    expect(db.reserved).toEqual([]);
  });
  it("still skips a model that cannot take the input size", async () => {
    const db = fake({ opusMaxInput: 100 });
    const r = await run(db);
    expect(r.ok && r.model).toBe("claude-haiku-5-5");
  });
});
