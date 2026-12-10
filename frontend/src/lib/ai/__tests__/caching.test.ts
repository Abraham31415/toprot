import { describe, expect, it } from "vitest";
import { z } from "zod";
import { messagesRequest, runAgent, type CreateRequest, type ModelResponse } from "@/lib/assistant/agent";
import { newEvidence } from "@/lib/assistant/answer";
import { BudgetGuard } from "../limits";
import { callStructured } from "../structured";
import { usageFromAnthropic } from "../anthropic-usage";
import { costMicroUsd } from "../cost";
import type { ModelPrice } from "../types";

// Prompt caching in the assistant loop and in PDF Compare, and how cache reads and writes reach the usage report and the price.

const SONNET: ModelPrice = {
  model_id: "claude-sonnet-5-5", display_name: "S", tier: "standard", input_micro_per_mtok: 2_000_000, output_micro_per_mtok: 10_000_000,
  cache_read_micro_per_mtok: 100_000, cache_write_5m_micro_per_mtok: 2_500_000, cache_write_1h_micro_per_mtok: 4_000_000, max_input_tokens: 200_000,
};

const req = (over: Partial<CreateRequest> = {}): CreateRequest => ({
  model: "claude-sonnet-5-5", max_tokens: 3000, system: "You are the assistant.", messages: [{ role: "user", content: "question" }],
  tools: [{ name: "final_answer", description: "Answer", input_schema: { type: "object" } }], tool_choice: { type: "auto" }, effort: "medium", signal: new AbortController().signal, ...over,
});

describe("assistant request caching", () => {
  it("ends the fixed tools + system prefix with a breakpoint and caches the growing conversation automatically", () => {
    const body = messagesRequest(req());
    expect(body.system).toEqual([{ type: "text", text: "You are the assistant.", cache_control: { type: "ephemeral" } }]);
    expect(body.cache_control).toEqual({ type: "ephemeral" });
    expect(body.tool_choice).toEqual({ type: "auto" });
    expect(body.output_config).toEqual({ effort: "medium" });
    expect(body).toMatchObject({ model: "claude-sonnet-5-5", max_tokens: 3000, messages: [{ role: "user", content: "question" }] });
  });

  it("keeps the cached prefix byte-identical across passes of a run", async () => {
    const seen: CreateRequest[] = [];
    const responses: ModelResponse[] = [
      { content: [{ type: "tool_use", id: "t1", name: "list_pdfs", input: {} }], stop_reason: "tool_use", usage: { input_tokens: 900, output_tokens: 40, cache_creation_input_tokens: 2000 } },
      { content: [{ type: "tool_use", id: "t2", name: "final_answer", input: { summary: "s", blocks: [], suggested_searches: [], caveats: [] } }], stop_reason: "tool_use", usage: { input_tokens: 150, output_tokens: 80, cache_read_input_tokens: 2000, cache_creation_input_tokens: 300 } },
    ];
    const r = await runAgent({
      create: async (q) => { seen.push(q); return responses[seen.length - 1]; }, model: SONNET.model_id, system: "sys", initialUser: "q", tools: ["list_pdfs"],
      toolContext: { data: { pdfs: async () => [{ id: "d", title: "T", pages: 1 }] } as never, studyId: null, documentIds: null, manuscriptIds: [], maxToolOutputChars: 6000, maxDocumentChars: 40000, evidence: newEvidence() },
      guard: new BudgetGuard({ max_iterations: 4, max_tool_calls: 4 }, SONNET, 1_000_000), signal: new AbortController().signal,
      maxIterations: 4, maxOutputTokens: 3000, inputBudgetChars: 200_000, maxTotalToolOutputChars: 30_000, effort: "medium",
    });
    const [a, b] = seen.map((q) => messagesRequest(q));
    expect(JSON.stringify([a.tools, a.system])).toBe(JSON.stringify([b.tools, b.system]));
    // The second pass resends the first pass's messages unchanged, followed by the new turn.
    expect(JSON.stringify(b.messages.slice(0, a.messages.length))).toBe(JSON.stringify(a.messages));
    // Cache reads and writes are summed into the run's usage report.
    expect(r.usage).toMatchObject({ input: 1050, output: 120, cacheRead: 2000, cacheWrite5m: 2300 });
  });
});

describe("cache usage and price", () => {
  it("reports cache reads and writes from the provider's usage", () => {
    expect(usageFromAnthropic({ input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 4000, cache_creation_input_tokens: 600, cache_creation: { ephemeral_5m_input_tokens: 600, ephemeral_1h_input_tokens: 0 } }))
      .toMatchObject({ input: 10, cacheRead: 4000, cacheWrite5m: 600, cacheWrite1h: 0 });
  });

  it("prices a Sonnet 5.5 cache read at $0.10 per million tokens", () => {
    expect(costMicroUsd(SONNET, { input: 0, output: 0, cacheRead: 1_000_000, cacheWrite5m: 0, cacheWrite1h: 0 })).toBe(100_000);
  });
});

describe("callStructured system caching", () => {
  const fake = () => {
    const calls: Record<string, unknown>[] = [];
    const client = { messages: { parse: async (body: Record<string, unknown>) => { calls.push(body); return { stop_reason: "end_turn", parsed_output: { ok: true }, usage: { input_tokens: 1, output_tokens: 1 } }; } } };
    return { client: client as never, calls };
  };
  const args = { model: "claude-sonnet-5-5", maxTokens: 1000, system: "fixed instructions", user: "u", schema: z.object({ ok: z.boolean() }), effort: "medium" as const, signal: new AbortController().signal };

  it("marks the system prompt as a breakpoint only when asked", async () => {
    const f = fake();
    await callStructured(f.client, { ...args, cacheSystem: true });
    await callStructured(f.client, args);
    expect(f.calls[0].system).toEqual([{ type: "text", text: "fixed instructions", cache_control: { type: "ephemeral" } }]);
    expect(f.calls[1].system).toBe("fixed instructions");
  });
});
