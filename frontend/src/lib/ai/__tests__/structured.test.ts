import { describe, expect, it } from "vitest";
import { callText } from "../structured";
import { AiCallFailure } from "../types";

// callText: the plain-text sibling of callStructured (tested in lib/writing/__tests__/ai.test.ts).

const fake = (response: object | Error) => {
  const calls: Record<string, unknown>[] = [];
  const client = { messages: { create: async (body: Record<string, unknown>) => { calls.push(body); if (response instanceof Error) throw response; return response; } } };
  return { client: client as never, calls };
};
const args = { model: "claude-sonnet-5-5", maxTokens: 6000, system: "s", user: "u", effort: "medium" as const, signal: new AbortController().signal };
const text = (t: string) => ({ type: "text", text: t });

describe("callText", () => {
  it("sends the effort explicitly and joins the text blocks, skipping thinking", async () => {
    const f = fake({ stop_reason: "end_turn", content: [{ type: "thinking", thinking: "" }, text("First."), text("Second.")], usage: { input_tokens: 20, output_tokens: 9 } });
    const r = await callText(f.client, args);
    expect(r.value).toBe("First.\nSecond.");
    expect(r.usage).toMatchObject({ input: 20, output: 9 });
    expect(f.calls[0]).toMatchObject({ max_tokens: 6000, output_config: { effort: "medium" } });
  });

  it("reports a refusal as refused, with its usage", async () => {
    const f = fake({ stop_reason: "refusal", content: [text("partial")], usage: { input_tokens: 20, output_tokens: 2 } });
    await expect(callText(f.client, args)).rejects.toMatchObject({ kind: "refused", usage: { input: 20 } });
  });

  it("never returns an answer cut off at max_tokens", async () => {
    const f = fake({ stop_reason: "max_tokens", content: [text("The mean was")], usage: { input_tokens: 20, output_tokens: 6000 } });
    const err = await callText(f.client, args).catch((e) => e);
    expect(err).toBeInstanceOf(AiCallFailure);
    expect(err).toMatchObject({ kind: "invalid_output", usage: { output: 6000 } });
  });

  it("reports empty output as unreadable and a provider error as such", async () => {
    await expect(callText(fake({ stop_reason: "end_turn", content: [], usage: {} }).client, args)).rejects.toMatchObject({ kind: "invalid_output" });
    await expect(callText(fake(new Error("overloaded")).client, args)).rejects.toMatchObject({ kind: "provider_error" });
  });
});
