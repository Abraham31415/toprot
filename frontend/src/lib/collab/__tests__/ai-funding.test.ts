import { describe, expect, it } from "vitest";
import { runAiOperation } from "@/lib/ai/run";
import { AiCallFailure, type RpcClient } from "@/lib/ai/types";

// Who pays in runAiOperation: a team project's shared credits pay for requests on that project, own credits everywhere else, and a
// pool-funded request is always settled on every exit.
const TEAM = "11111111-1111-4111-8111-111111111111";
const config = {
  feature: { feature_key: "f", max_output_tokens: 1000, max_input_chars: 10000, max_iterations: 1, max_tool_calls: 0, max_op_cost_micro_usd: 100000, enabled: true },
  models: [{ model_id: "m", display_name: "M", tier: "light", input_micro_per_mtok: 1000000, output_micro_per_mtok: 5000000, cache_read_micro_per_mtok: 0, cache_write_5m_micro_per_mtok: 0, cache_write_1h_micro_per_mtok: 0, max_input_tokens: 100000 }],
  credit_value_micro_usd: 1000,
};
const usage = { input: 100, output: 50, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0, toolUsage: {}, iterations: 1 };

const STUDY = "22222222-2222-4222-8222-222222222222";
function fake(opts: { teamProject?: boolean; role?: string; state?: string; poolEnabled?: boolean; teamReserve?: Record<string, unknown>; ownReserve?: Record<string, unknown> } = {}) {
  const calls: string[] = [];
  const rpc: RpcClient["rpc"] = async (fn) => {
    calls.push(fn);
    switch (fn) {
      case "ai_load_config": return { data: config, error: null };
      case "ai_platform_month_status": return { data: { exceeded: false }, error: null };
      case "team_role_of": return { data: opts.role ?? "member", error: null };
      case "team_entitlements": return { data: { state: opts.state ?? "active" }, error: null };
      case "ai_reserve": return { data: opts.ownReserve ?? { ok: true, event_id: "e1", period_id: "p1", plan: "intro", reserved_mcr: 10 }, error: null };
      case "team_ai_reserve": return { data: opts.teamReserve ?? { ok: true, event_id: "e2", period_id: "p1", plan: "intro", reserved_mcr: 10 }, error: null };
      case "ai_commit": return { data: { ok: true, charged_mcr: 5, cost_micro_usd: 500 }, error: null };
      case "ai_release": return { data: { ok: true }, error: null };
      case "team_ai_settle": return { data: { ok: true }, error: null };
      default: return { data: null, error: null };
    }
  };
  const from = (table: string) => ({ select: () => ({ eq: () => ({ maybeSingle: async () => {
    calls.push(`from:${table}`);
    if (table === "studies") return { data: { team_id: opts.teamProject ? TEAM : null }, error: null };
    if (table === "team_credit_pools") return { data: { enabled: opts.poolEnabled ?? true }, error: null };
    return { data: null, error: null };
  } }) }) });
  return { calls, db: { rpc, from } as unknown as RpcClient };
}
const base = { userId: "u1", feature: "f", idempotencyKey: "key-12345678", inputChars: 100, settleRetryDelayMs: 0 };

describe("AI funding", () => {
  it("charges the requester's own credits when there is no project, and never touches a pool", async () => {
    const { db, calls } = fake({ teamProject: true });
    const r = await runAiOperation({ ...base, db, call: async () => ({ value: "ok", usage }) });
    expect(r.ok).toBe(true);
    expect(calls).toContain("ai_reserve");
    expect(calls).not.toContain("team_ai_reserve");
    expect(calls).not.toContain("team_ai_settle");
  });

  it("charges own credits on a personal project", async () => {
    const { db, calls } = fake({ teamProject: false });
    const r = await runAiOperation({ ...base, db, studyId: STUDY, call: async () => ({ value: "ok", usage }) });
    expect(r.ok).toBe(true);
    expect(calls).toContain("ai_reserve");
    expect(calls).not.toContain("team_ai_reserve");
  });

  it("uses the team's shared credits on a team project, and settles them after the charge", async () => {
    const { db, calls } = fake({ teamProject: true });
    const r = await runAiOperation({ ...base, db, studyId: STUDY, call: async () => ({ value: "ok", usage }) });
    expect(r.ok).toBe(true);
    expect(calls).toContain("team_ai_reserve");
    expect(calls).not.toContain("ai_reserve");
    expect(calls.indexOf("ai_commit")).toBeLessThan(calls.indexOf("team_ai_settle"));
  });

  it("uses own credits on a team project for a guest, a lapsed plan or switched-off shared credits", async () => {
    for (const o of [{ role: "guest" }, { state: "lapsed" }, { poolEnabled: false }]) {
      const { db, calls } = fake({ teamProject: true, ...o });
      const r = await runAiOperation({ ...base, db, studyId: STUDY, call: async () => ({ value: "ok", usage }) });
      expect(r.ok).toBe(true);
      expect(calls).toContain("ai_reserve");
      expect(calls).not.toContain("team_ai_reserve");
    }
  });

  it("settles the pool when the provider fails and when it times out, so no hold is left behind", async () => {
    const a = fake({ teamProject: true });
    const failed = await runAiOperation({ ...base, db: a.db, studyId: STUDY, call: async () => { throw new AiCallFailure("boom", "provider_error"); } });
    expect(failed.ok).toBe(false);
    expect(a.calls).toEqual(expect.arrayContaining(["ai_release", "team_ai_settle"]));
    const b = fake({ teamProject: true });
    const slow = await runAiOperation({ ...base, db: b.db, studyId: STUDY, timeoutMs: 5, call: ({ signal }) => new Promise<never>((_, rej) => signal.addEventListener("abort", () => rej(new Error("aborted")))) });
    expect(!slow.ok && slow.code).toBe("timeout");
    expect(b.calls).toContain("team_ai_settle");
  });

  it("does not fall back to personal credits when the team's credits refuse, and says why", async () => {
    const { db, calls } = fake({ teamProject: true, teamReserve: { ok: false, code: "team_pool_exhausted" } });
    const r = await runAiOperation({ ...base, db, studyId: STUDY, call: async () => ({ value: "never", usage }) });
    expect(!r.ok && r.code).toBe("team_pool_exhausted");
    expect(!r.ok && r.message).toMatch(/team administrator/i);
    expect(calls).not.toContain("ai_reserve");
    expect(calls).not.toContain("ai_commit");
  });

  it("lets a caller force own-credit funding", async () => {
    const { db, calls } = fake({ teamProject: true });
    const r = await runAiOperation({ ...base, db, studyId: STUDY, fundingTeamId: null, call: async () => ({ value: "ok", usage }) });
    expect(r.ok).toBe(true);
    expect(calls).toContain("ai_reserve");
    expect(calls).not.toContain("from:studies");
  });
});
