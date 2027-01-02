// The browser side of "Which tool do I need" (see pick.ts): when to offer it, and the note a calculator page shows about what AI filled.
// Also which results AI may write about. Kept free of the calculator registry so the /tools directory does not load every calculator.

import type { Calculator } from "../types";

export const MAX_QUESTION = 600;

/** Calculators whose result AI may explain: those that compute numbers, not the builders that write documents. */
export const canExplain = (c: Calculator) => c.formulaLabel !== "How it works" && c.kind === "calculator";
/** Calculators that give a sample size, for which AI may write the protocol's justification paragraph. */
export const canJustify = (c: Calculator) => canExplain(c) && c.category === "sample-size";

/** Whether a search looks like a description of a study rather than a tool's name: several words, or no tool matches it. */
export function looksLikeQuestion(query: string, matches: number): boolean {
  const words = query.trim().split(/\s+/).filter(Boolean);
  return words.length >= 4 || (matches === 0 && words.length >= 2);
}

/** Session storage key for what AI filled on a calculator, read once by the calculator page to say which inputs came from AI. */
export const prefillKey = (slug: string) => `toprot:tool-ai-prefill:${slug}`;
export type PrefillNote = { reason: string; filled: { id: string; label: string; value: string }[]; missing: string[] };

export function readPrefillNote(raw: string | null): PrefillNote | null {
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as PrefillNote;
    if (typeof d?.reason !== "string" || !Array.isArray(d.filled) || !Array.isArray(d.missing)) return null;
    return {
      reason: d.reason.slice(0, 300),
      filled: d.filled.filter((x) => x && typeof x.id === "string" && typeof x.label === "string" && typeof x.value === "string").slice(0, 30),
      missing: d.missing.filter((m) => typeof m === "string").slice(0, 4),
    };
  } catch { return null; }
}
