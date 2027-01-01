import { describe, expect, it } from "vitest";
import { aiErrorAction } from "@/components/ai/ai-error";
import { runAiOperation } from "@/lib/ai/run";
import type { RpcClient } from "@/lib/ai/types";
import { safeNext } from "@/lib/collab/next-path";
import { assistantPath, carriesQuestion, cleanQuestion, FREE_QUESTION_LOW, FREE_QUESTION_USED, PUBLIC_QUESTION_CHARS } from "../free-question";
import { literatureAccess } from "../literature-access";

describe("a question carried to the assistant", () => {
  it("keeps its words, on one line and within the limit", () => {
    expect(cleanQuestion("  Is\tmyopia\n rising? ", 100)).toBe("Is myopia rising?");
    expect(cleanQuestion("x".repeat(500), 300)).toHaveLength(300);
    for (const v of [undefined, null, 3, ["a"]]) expect(cleanQuestion(v, 10)).toBe("");
  });
  it("always makes an address that sign-in accepts, in any alphabet", () => {
    for (const q of ["Is 5% + 3 > 7?", "ማ".repeat(PUBLIC_QUESTION_CHARS), "😀".repeat(PUBLIC_QUESTION_CHARS), "a/../b\\c"]) {
      const path = assistantPath(q);
      expect(safeNext(path), q.slice(0, 10)).toBe(path);
      expect(carriesQuestion(path)).toBe(true);
      expect(q.startsWith(new URL(path, "https://x.test").searchParams.get("ask")!)).toBe(true);
    }
    expect(assistantPath(" ")).toBe("/assistant");
    expect(carriesQuestion("/assistant")).toBe(false);
  });
  it("links to the plans when the free question is gone", () => {
    for (const m of [FREE_QUESTION_USED, FREE_QUESTION_LOW]) expect(aiErrorAction(m)?.href).toBe("/pricing");
  });
});

const db = (state: unknown, available = 150_000, error: unknown = null): RpcClient => ({
  rpc: async (fn) => (fn === "assistant_literature_access" ? { data: state, error: error as null } : { data: { available_mcr: available, credit_value_micro_usd: 1000 }, error: null }),
});

describe("literatureAccess", () => {
  it("holds what the account has for its free question, if that is enough to answer one", async () => {
    expect(await literatureAccess(db("free"), "u")).toEqual({ state: "free", holdMicroUsd: 150_000 });
    expect(await literatureAccess(db("free", 120_000), "u")).toEqual({ state: "free", holdMicroUsd: 120_000 });
    expect(await literatureAccess(db("free", 119_999), "u")).toEqual({ state: "low" });
  });
  it("sets no hold for a plan, and leaves the decision to the database when it cannot tell", async () => {
    for (const s of ["plan", "used", "none"]) expect(await literatureAccess(db(s), "u")).toEqual({ state: s });
    expect(await literatureAccess(db(null, 0, { message: "no such function" }), "u")).toEqual({ state: "unknown" });
    expect(await literatureAccess(db("surprise"), "u")).toEqual({ state: "unknown" });
  });
});

describe("maxHoldMicroUsd", () => {
  const model = { model_id: "m", display_name: "m", tier: "standard", input_micro_per_mtok: 2_000_000, output_micro_per_mtok: 10_000_000, cache_read_micro_per_mtok: 0, cache_write_5m_micro_per_mtok: 0, cache_write_1h_micro_per_mtok: 0, max_input_tokens: 200_000 };
  async function held(maxHoldMicroUsd?: number, spendOutput = 1000) {
    let reserve = 0, stopped = false;
    const rpc: RpcClient = { rpc: async (fn, args = {}) => {
      if (fn === "ai_load_config") return { data: { feature: { feature_key: "assistant_literature", max_output_tokens: 14_000, max_input_chars: 150_000, max_iterations: 6, max_tool_calls: 8, max_op_cost_micro_usd: 400_000, enabled: true }, models: [model], credit_value_micro_usd: 1000 }, error: null };
      if (fn === "ai_reserve") { reserve = Number(args.p_reserve_micro_usd); return { data: { ok: true, event_id: "e", period_id: "p", plan: "intro", reserved_mcr: reserve }, error: null }; }
      return { data: { ok: true, charged_mcr: 1, cost_micro_usd: 1 }, error: null };
    } };
    const usage = { input: 0, output: spendOutput, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0, toolUsage: {}, iterations: 1 };
    await runAiOperation({ db: rpc, userId: "u", feature: "assistant_literature", idempotencyKey: "key-12345678", inputChars: 150_000, fundingTeamId: null, maxHoldMicroUsd,
      call: async ({ guard }) => { try { guard.addUsage(usage); } catch { stopped = true; } return { value: 1, usage }; } });
    return { reserve, stopped };
  }
  it("is why a free account can ask at all: the worst case is more than its 150 credits", async () => {
    expect((await held()).reserve).toBeGreaterThan(150_000);
    expect((await held(150_000)).reserve).toBe(150_000);
  });
  it("never raises the hold, and stops the run at the amount held", async () => {
    const usual = (await held()).reserve;
    expect((await held(9_000_000)).reserve).toBe(usual);
    expect((await held(150_000, 14_000)).stopped).toBe(false);
    expect((await held(150_000, 15_000)).stopped).toBe(true);
  });
});
