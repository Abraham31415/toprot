import type Anthropic from "@anthropic-ai/sdk";
import { BudgetExceededError, type BudgetGuard } from "@/lib/ai/limits";
import { addUsage, usageFromAnthropic } from "@/lib/ai/anthropic-usage";
import { estimateInputTokens } from "@/lib/ai/cost";
import type { Effort } from "@/lib/ai/structured";
import type { UsageReport } from "@/lib/ai/types";
import { FinalAnswerSchema, type FinalAnswer } from "./answer";
import type { OnStep } from "./progress";
import { runTool, toolSchemas, type ToolContext } from "./tools";
import type { ToolName } from "./tasks";
import { z } from "zod";

// A bounded agent loop. It cannot run away: every pass goes through BudgetGuard (iterations, tool calls, cost), total
// output tokens, total input size and total tool output are each capped here, and the last allowed pass is forced to
// give an answer. The provider call is injected so the loop can be tested without a network.

export type Block = { type: "text"; text: string } | { type: "tool_use"; id: string; name: string; input: unknown };
export type ModelResponse = { content: Block[]; stop_reason?: string | null; usage?: Parameters<typeof usageFromAnthropic>[0] };
type Message = { role: "user" | "assistant"; content: unknown };

export type CreateRequest = {
  model: string;
  max_tokens: number;
  system: string;
  messages: Message[];
  tools: { name: string; description: string; input_schema: Record<string, unknown> }[];
  tool_choice?: { type: "auto" } | { type: "tool"; name: string };
  /** Sent as output_config.effort: the models think by default and max_tokens covers the thinking and the answer together. */
  effort: Effort;
  signal: AbortSignal;
};
export type CreateFn = (req: CreateRequest) => Promise<ModelResponse>;

/**
 * The Messages API body for one pass, with prompt caching. The tools and the system prompt are identical on every pass of a run (and
 * across runs of the same task), so an explicit breakpoint ends that prefix. Top-level automatic caching adds a second breakpoint that
 * moves along the growing conversation, so each pass reads the previous pass's history from the cache instead of paying for it again.
 * Prefixes under the model's minimum (512 tokens on the current models) are simply not cached. Cache reads and writes come back in
 * `usage` and are charged at their own prices (ai_model_pricing) through the normal usage report.
 */
export function messagesRequest(req: CreateRequest): Anthropic.MessageCreateParamsNonStreaming {
  return {
    model: req.model,
    max_tokens: req.max_tokens,
    system: [{ type: "text", text: req.system, cache_control: { type: "ephemeral" } }],
    messages: req.messages as Anthropic.MessageParam[],
    tools: req.tools as Anthropic.Tool[],
    ...(req.tool_choice ? { tool_choice: req.tool_choice } : {}),
    output_config: { effort: req.effort },
    cache_control: { type: "ephemeral" },
  };
}

export type AgentStop = "answered" | "iterations" | "tool_calls" | "cost" | "output_tokens" | "input_budget" | "no_final_answer" | "interrupted" | "refused";

export type AgentResult = {
  answer: FinalAnswer | null;
  /** Plain text the model wrote if it never produced a structured answer. */
  looseText: string;
  stop: AgentStop;
  usage: UsageReport;
  iterations: number;
  toolCalls: number;
};

export type AgentOptions = {
  create: CreateFn;
  model: string;
  effort: Effort;
  system: string;
  initialUser: string;
  history?: { role: "user" | "assistant"; content: string }[];
  tools: ToolName[];
  toolContext: ToolContext;
  guard: BudgetGuard;
  signal: AbortSignal;
  maxIterations: number;
  /** Total output tokens the whole run may use. */
  maxOutputTokens: number;
  /** Total characters the model may be sent across all passes. */
  inputBudgetChars: number;
  maxTotalToolOutputChars: number;
  /** Told before each pass and each tool call, for step progress on the page. Never given anything the model wrote. */
  onStep?: OnStep;
  /** Looks at the first answer and says what is wrong with it, or null. Asked once, and only while another pass is allowed. */
  review?: (answer: FinalAnswer) => string | null;
};

const FINAL = "final_answer";
const FINAL_SCHEMA = z.toJSONSchema(FinalAnswerSchema) as Record<string, unknown>;
const zero = (): UsageReport => ({ input: 0, output: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0, toolUsage: {}, iterations: 0 });
const charsOf = (m: Message[]) => JSON.stringify(m).length;
/** Most output tokens one pass may use (thinking included), within the run's total. Non-streaming, so kept well under SDK timeouts. */
export const PASS_MAX_TOKENS = 12_000;
export const FINAL_NOTE = "No more tool calls are available. Call final_answer now with what you have read so far.";

/** Adds a text note to the last (user) message: after its tool results, or after its text. */
function appendNote(messages: Message[], note: string): void {
  const last = messages[messages.length - 1];
  if (!last || last.role !== "user") return;
  if (typeof last.content === "string") last.content = [{ type: "text", text: last.content }, { type: "text", text: note }];
  else if (Array.isArray(last.content)) last.content = [...last.content, { type: "text", text: note }];
}

export async function runAgent(o: AgentOptions): Promise<AgentResult> {
  const messages: Message[] = [...(o.history ?? []).map((h) => ({ role: h.role, content: h.content })), { role: "user", content: o.initialUser }];
  const tools = [...toolSchemas(o.tools), { name: FINAL, description: "Give the final answer to the user. Call this exactly once, when you are done.", input_schema: FINAL_SCHEMA }];
  let usage = zero();
  let toolCalls = 0;
  let iterations = 0;
  let toolOutputChars = 0;
  let looseText = "";
  let corrections = 0;
  /** An answer sent back once to be corrected. It stands if the run ends before a better one arrives. */
  let draft: FinalAnswer | null = null;

  const done = (stop: AgentStop, answer: FinalAnswer | null = null): AgentResult => ({ answer: answer ?? draft, looseText, stop: !answer && draft && stop !== "refused" ? "answered" : stop, usage, iterations, toolCalls });

  for (;;) {
    try { o.guard.beforeIteration(); }
    catch (e) { if (e instanceof BudgetExceededError) return done(e.limit === "iterations" ? "iterations" : "cost"); throw e; }
    iterations++;

    const outputLeft = o.maxOutputTokens - usage.output;
    if (outputLeft < 200) return done("output_tokens");
    const overInput = estimateInputTokens(charsOf(messages) + o.system.length) > estimateInputTokens(o.inputBudgetChars);
    // The last allowed pass, or an exhausted input or tool budget, must produce the answer now.
    const mustAnswer = iterations >= o.maxIterations || overInput || toolOutputChars >= o.maxTotalToolOutputChars;
    if (overInput && iterations === 1) return done("input_budget");

    // Current Sonnet and Opus models reject a forced tool_choice, so the last pass asks for the answer in words instead: a note at the
    // end of the newest user turn (not yet sent, so nothing already sent is edited).
    if (mustAnswer) appendNote(messages, FINAL_NOTE);
    o.onStep?.({ kind: "thinking", pass: iterations });
    let resp: ModelResponse;
    try {
      resp = await o.create({
        model: o.model, max_tokens: Math.min(outputLeft, PASS_MAX_TOKENS), system: o.system, messages: messages.slice(), tools, effort: o.effort, signal: o.signal,
        tool_choice: { type: "auto" },
      });
    } catch (e) {
      if (o.signal.aborted) throw e;
      // Keep the usage already incurred; the caller reports the run as interrupted.
      if (iterations > 1) return done("interrupted");
      throw e;
    }
    usage = addUsage(usage, usageFromAnthropic(resp.usage));
    try { o.guard.addUsage(usageFromAnthropic(resp.usage)); }
    catch (e) { if (e instanceof BudgetExceededError) { return finishFromText(resp, "cost"); } throw e; }
    // Check the stop reason before reading the content. A refusal carries no usable answer. A pass cut off at max_tokens may hold a
    // half-written tool call, so no tool is run from it: a complete final_answer is kept, anything else ends the run.
    if (resp.stop_reason === "refusal") return done("refused");
    if (resp.stop_reason === "max_tokens") return finishFromText(resp, "output_tokens");

    messages.push({ role: "assistant", content: resp.content });
    const uses = resp.content.filter((b): b is Extract<Block, { type: "tool_use" }> => b.type === "tool_use");
    const text = resp.content.filter((b): b is Extract<Block, { type: "text" }> => b.type === "text").map((b) => b.text).join("\n").trim();
    if (text) looseText = text;

    if (!uses.length) return done("no_final_answer");

    const results: unknown[] = [];
    let answer: FinalAnswer | null = null;
    for (const u of uses) {
      if (u.name === FINAL) {
        const parsed = FinalAnswerSchema.safeParse(u.input);
        const wrong = parsed.success && !draft && iterations < o.maxIterations ? o.review?.(parsed.data) ?? null : null;
        if (parsed.success && wrong) { draft = parsed.data; results.push({ type: "tool_result", tool_use_id: u.id, is_error: true, content: wrong }); }
        else if (parsed.success) { answer = parsed.data; results.push({ type: "tool_result", tool_use_id: u.id, content: "Received." }); }
        else if (corrections < 1 && iterations < o.maxIterations) { corrections++; results.push({ type: "tool_result", tool_use_id: u.id, is_error: true, content: "The answer did not match the required format. Call final_answer again with a valid structure." }); }
        else results.push({ type: "tool_result", tool_use_id: u.id, is_error: true, content: "Invalid answer format." });
        continue;
      }
      try { o.guard.beforeToolCall(); }
      catch (e) {
        if (e instanceof BudgetExceededError) { results.push({ type: "tool_result", tool_use_id: u.id, is_error: true, content: "Tool call limit reached. Give your final answer now with what you have." }); toolOutputChars = o.maxTotalToolOutputChars; continue; }
        throw e;
      }
      toolCalls++;
      o.onStep?.({ kind: "tool", name: u.name });
      let content: string;
      if (toolOutputChars >= o.maxTotalToolOutputChars) content = "Tool output budget used up. Give your final answer now with what you have.";
      else { content = await runTool(u.name, u.input, o.toolContext, o.tools); toolOutputChars += content.length; }
      results.push({ type: "tool_result", tool_use_id: u.id, content });
    }
    if (answer) return done("answered", answer);
    messages.push({ role: "user", content: results });
  }

  function finishFromText(resp: ModelResponse, stop: AgentStop): AgentResult {
    const t = resp.content.filter((b): b is Extract<Block, { type: "text" }> => b.type === "text").map((b) => b.text).join("\n").trim();
    if (t) looseText = t;
    const fin = resp.content.find((b): b is Extract<Block, { type: "tool_use" }> => b.type === "tool_use" && b.name === FINAL);
    const parsed = fin ? FinalAnswerSchema.safeParse(fin.input) : null;
    return done(parsed?.success ? "answered" : stop, parsed?.success ? parsed.data : null);
  }
}
