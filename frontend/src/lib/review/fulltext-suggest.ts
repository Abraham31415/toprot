import { z } from "zod";
import { wrapUntrusted } from "@/lib/ai/untrusted";
import { formatPassages, locateQuote, type Passage } from "@/lib/pdf/qa";
import { FULL_TEXT_REASONS } from "./prisma";
import type { Criterion } from "./suggest";

// Full-text screening helper. From the study's own PDF, the model suggests include, exclude or unsure, names the review's criteria its
// reason relies on, picks the exclusion reason for the PRISMA diagram, and copies the words of the paper it relies on. This module checks
// every part: a suggestion to include or exclude whose criteria or quote do not hold up is shown as "unsure". The quote and page shown are
// the stored text's own, never the model's copy. It never decides: the reviewer accepts a suggestion with a click. Pure, for tests.

export type FullTextSuggestion = {
  suggestion: "include" | "exclude" | "unsure";
  reason: string;
  criteria: string[];
  /** For an exclusion: one of the PRISMA reasons, or a short one of the model's own. */
  excludeReason: string | null;
  quote: string | null;
  page: number | null;
  downgradedFrom?: "include" | "exclude";
};

export const MAX_FT_REASON = 400;

export const FT_SYSTEM = `You help a researcher decide whether a study belongs in their systematic or scoping review, from the study's full text. You suggest; the researcher decides.

You are given the review's eligibility criteria, numbered I1, I2, ... (inclusion) and E1, E2, ... (exclusion), and numbered excerpts of the study's PDF, each with its page.

- suggestion "include" only if the full text shows the study meets every inclusion criterion and no exclusion criterion applies.
- suggestion "exclude" if the full text clearly shows an exclusion criterion applies or an inclusion criterion is not met.
- otherwise "unsure", for example when the excerpts do not say.
- criteria: the ids of the criteria your reason relies on. Use only the ids given.
- exclusion_reason: for "exclude", the one reason that settles it, chosen from this list when one fits: ${FULL_TEXT_REASONS.join("; ")}. Otherwise a few words of your own. Empty for include or unsure.
- reason: one or two short sentences that name those criteria.
- quote: the exact words from one excerpt that your reason relies on most, copied verbatim (at least a sentence). excerpt: that excerpt's number.
Judge only from the excerpts and the criteria. Do not use outside knowledge about the study.`;

export const FtSchema = z.object({
  suggestion: z.enum(["include", "exclude", "unsure"]),
  criteria: z.array(z.string()).max(12).describe("Ids of the criteria the reason relies on, e.g. I2 or E1."),
  exclusion_reason: z.string().describe("For exclude: the PRISMA reason. Empty otherwise."),
  reason: z.string().describe("One or two short sentences naming those criteria."),
  quote: z.string().describe("Exact words from one excerpt that the reason relies on."),
  excerpt: z.number().int().describe("The number of the excerpt the quote comes from."),
});
export type FtModelOutput = z.infer<typeof FtSchema>;

export function buildFtUser(criteria: Criterion[], study: { label: string; title: string }, passages: Passage[]): string {
  const crit = criteria.map((c) => `${c.id} (${c.kind}): ${c.text}`).join("\n");
  return `Eligibility criteria:\n${crit}\n\nStudy: ${study.label}. ${study.title}\n\n${wrapUntrusted(`Excerpts of the study's PDF:\n\n${formatPassages(passages)}`)}`;
}

const clip = (s: string, max: number) => { const t = s.replace(/\s+/g, " ").trim(); return t.length <= max ? t : `${t.slice(0, max - 3).trimEnd()}...`; };

/** Finds a quote in the excerpt the model named, or failing that in any excerpt. The stored text's own words and page, or null. */
export function findQuote(quote: string, passages: Passage[], excerpt?: number): { quote: string; page: number } | null {
  if (!quote.trim()) return null;
  const order = [...passages.filter((p) => p.n === excerpt), ...passages.filter((p) => p.n !== excerpt)];
  for (const p of order) { const q = locateQuote(p.text, quote); if (q) return { quote: q, page: p.page }; }
  return null;
}

/**
 * Checks a suggestion against the criteria and the PDF. Unknown criterion ids are removed. An include must cite an inclusion criterion
 * and no exclusion criterion; an exclude must cite at least one criterion and give a reason; both must quote words found in the PDF.
 * A suggestion that fails is kept as "unsure", with what the model leaned towards.
 */
export function verifyFullText(out: FtModelOutput, criteria: Criterion[], passages: Passage[]): FullTextSuggestion {
  const known = new Map(criteria.map((c) => [c.id.toUpperCase(), c]));
  const hasInclusion = criteria.some((c) => c.kind === "inclusion");
  const ids = [...new Set(out.criteria.map((x) => x.trim().toUpperCase()).filter((x) => known.has(x)))];
  const cited = ids.map((x) => known.get(x)!);
  const found = findQuote(out.quote, passages, out.excerpt);
  const excludeReason = out.suggestion === "exclude" ? clip(out.exclusion_reason, 120) || null : null;
  let ok = true;
  if (out.suggestion === "include") ok = !!found && !cited.some((c) => c.kind === "exclusion") && (!hasInclusion || cited.some((c) => c.kind === "inclusion"));
  if (out.suggestion === "exclude") ok = !!found && cited.length > 0 && !!excludeReason;
  return {
    suggestion: ok ? out.suggestion : "unsure", reason: clip(out.reason, MAX_FT_REASON) || "No reason given.", criteria: ids,
    excludeReason: ok ? excludeReason : null, quote: found?.quote ?? null, page: found?.page ?? null,
    ...(!ok && out.suggestion !== "unsure" ? { downgradedFrom: out.suggestion } : {}),
  };
}

/** Searches of the PDF that find the passages the criteria turn on, when the whole paper does not fit. */
export const ftQueries = (criteria: Criterion[]): string[] => criteria.map((c) => c.text).slice(0, 20);
