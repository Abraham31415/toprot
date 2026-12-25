// Standard and Deep. Standard is every feature as it is (its own model chain, unchanged). Deep is offered only where more reading
// and checking pays off: it uses the feature's "_deep" row (a stronger model, a larger output allowance, a higher effort) and costs
// more. Nothing ever switches to a cheaper model by itself; Deep is only ever the person's own choice.

export type AiMode = "standard" | "deep";
export type Effort = "low" | "medium" | "high";

/** Features with a Deep version (an ai_features row named `<feature>_deep`, added by migrations 20270213090000 and 20270314090000). */
export const DEEP_FEATURES = [
  "protocol_review", "writing_review", "writing_draft", "writing_reporting", "writing_consistency", "pdf_qa", "pdf_compare", "data_analyst",
  "writing_journal_fit",
] as const;

export const isAiMode = (x: unknown): x is AiMode => x === "standard" || x === "deep";

/** The ai_features key to charge for this request. Anything unknown, or a feature without a Deep version, stays Standard. */
export function featureFor(base: string, mode: unknown): string {
  return mode === "deep" && (DEEP_FEATURES as readonly string[]).includes(base) ? `${base}_deep` : base;
}

/** Deep always thinks at a high effort; Standard keeps the feature's own effort. */
export function effortFor(standard: Effort, mode: unknown): Effort {
  return mode === "deep" ? "high" : standard;
}
