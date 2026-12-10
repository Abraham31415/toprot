import type Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { z } from "zod";
import { usageFromAnthropic } from "./anthropic-usage";
import { AiCallFailure, type UsageReport } from "./types";

// Server only. One structured-output call to Claude for a metered operation (use inside runAiOperation's `call`).
//
// The current models think before answering by default, and max_tokens covers the thinking and the answer together, so every call
// sets its effort explicitly instead of relying on the model's default. The stop reason is checked before the output is read:
// a refusal is reported as such, and an answer cut off at max_tokens (no parsed output) as unreadable, with its real usage.

export type Effort = "low" | "medium" | "high";

export async function callStructured<S extends z.ZodType>(
  client: Anthropic,
  args: { model: string; maxTokens: number; system: string; user: string; schema: S; effort: Effort; signal: AbortSignal },
): Promise<{ value: z.infer<S>; usage: UsageReport }> {
  let response;
  try {
    response = await client.messages.parse(
      {
        model: args.model, max_tokens: args.maxTokens, system: args.system,
        messages: [{ role: "user", content: args.user }],
        output_config: { format: zodOutputFormat(args.schema), effort: args.effort },
      },
      { signal: args.signal },
    );
  } catch (err) {
    throw new AiCallFailure((err as Error).message, "provider_error");
  }
  const usage = usageFromAnthropic(response.usage);
  if (response.stop_reason === "refusal") throw new AiCallFailure("model refused", "refused", usage);
  if (!response.parsed_output) throw new AiCallFailure(`unparseable model output (${response.stop_reason ?? "no stop reason"})`, "invalid_output", usage);
  return { value: response.parsed_output as z.infer<S>, usage };
}
