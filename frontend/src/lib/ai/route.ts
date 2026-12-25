import { estimateInputTokens, worstCaseMicroUsd } from "./cost";
import type { AiConfig, ModelPrice } from "./types";

export interface Candidate {
  model: ModelPrice;
  worstCaseMicroUsd: number;
  /** The worst case is above the feature's per-operation ceiling: run.ts asks the person to confirm the higher cost first. */
  overCap: boolean;
}

/**
 * Walk the feature's model chain (preferred model first) and keep the models that can take the input size. A model is never
 * dropped for cost: when the preferred model's worst case is above the per-operation ceiling it is marked overCap and the
 * person is asked to confirm the higher credit cost (run.ts), rather than the request silently running on a cheaper model.
 * The caller reserves only the first candidate.
 */
export function routeCandidates(config: AiConfig, totalInputChars: number): Candidate[] {
  const inputTokens = estimateInputTokens(totalInputChars);
  const out: Candidate[] = [];
  for (const model of config.models) {
    if (inputTokens > model.max_input_tokens) continue;
    const worst = worstCaseMicroUsd(model, inputTokens, config.feature.max_output_tokens);
    out.push({ model, worstCaseMicroUsd: worst, overCap: worst > config.feature.max_op_cost_micro_usd });
  }
  return out;
}
