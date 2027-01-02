import { parseNumbers } from "./helpers";
import { getCalculator } from "./registry";
import type { Calculator, ToolResult } from "./types";

export const MAX_INPUT_CHARS = 20000;

/** Recompute on the server from the raw inputs. The browser's copy of the result is never trusted. */
export function recompute(slug: string, raw: Record<string, string>, maxChars = MAX_INPUT_CHARS): { calc: Calculator; result: ToolResult } | { error: string } {
  const calc = getCalculator(slug);
  if (!calc) return { error: "Unknown calculator." };
  const entries = Object.entries(raw ?? {});
  const known = new Set(calc.fields.map((f) => f.id));
  if (entries.some(([k, v]) => !known.has(k) || typeof v !== "string")) return { error: "Unexpected input." };
  if (entries.reduce((n, [, v]) => n + v.length, 0) > maxChars) return { error: "Inputs are too large to save." };
  const parsed = parseNumbers(calc.fields, raw);
  if ("error" in parsed) return { error: parsed.error };
  let result: ToolResult;
  try {
    result = calc.run(parsed.n, raw);
  } catch (e) {
    return { error: (e as Error).message || "The calculation failed." };
  }
  if (result.error) return { error: result.error };
  return { calc, result };
}
