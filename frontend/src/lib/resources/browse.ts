// Searching and filtering the guide list on the Resources page. Pure functions, so they can be tested without a browser.

import { conceptScore, conceptsIn } from "@/lib/tools/question-search";
import { internalSlugFor } from "@/lib/tools/aliases";

export type GuideCard = {
  slug: string;
  title: string;
  summary: string;
  category: string;
  keywords: string[];
  minutes: number;
  featured: boolean;
  updatedOn: string;
  /** The tools the guide links to, by their public slug (as in the guide's front matter). */
  tools: string[];
};

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9%+ ]+/g, " ").replace(/\s+/g, " ").trim();

/** Every word typed must appear in the title, summary, keywords or category name. Title matches rank first. */
export function searchGuides(guides: GuideCard[], query: string, category: string | "all", categoryName: (id: string) => string): GuideCard[] {
  const words = norm(query).split(" ").filter(Boolean);
  const inCategory = guides.filter((g) => category === "all" || g.category === category);
  if (words.length === 0) return inCategory;
  const scored: { g: GuideCard; score: number }[] = [];
  for (const g of inCategory) {
    const title = norm(g.title);
    const rest = norm([g.summary, g.keywords.join(" "), categoryName(g.category)].join(" "));
    if (!words.every((w) => title.includes(w) || rest.includes(w))) continue;
    scored.push({ g, score: words.reduce((n, w) => n + (title.includes(w) ? 3 : 0) + (rest.includes(w) ? 1 : 0), 0) });
  }
  return scored.sort((a, b) => b.score - a.score || a.g.title.localeCompare(b.g.title)).map((x) => x.g);
}

const QUESTION_STOP = new Set(["or", "and", "of", "in", "to", "a", "the", "for", "vs", "is", "are", "was", "be", "what", "which", "how", "do", "does", "i", "we",
  "my", "our", "need", "want", "with", "among", "at", "on", "by", "from", "study", "research", "guide", "guides", "using", "use", "this", "that", "should", "can"]);
const questionWords = (q: string) => norm(q).split(" ").filter((w) => w && !QUESTION_STOP.has(w));

/** Whether a search is a sentence about a study rather than a guide's title: two or more words that carry meaning. */
export const isGuideQuestion = (query: string) => questionWords(query).length >= 2;

/** The directory's slug for a guide's tool: the hubs keep their own, other public addresses map back to the calculator. */
const toolKey = (publicSlug: string) => (publicSlug === "sample-size-calculator" || publicSlug === "statistical-power-calculator" ? publicSlug : internalSlugFor(publicSlug));

/**
 * Guides for a study question that no guide's words all match: a guide fits as well as the best of its tools answers what the question
 * is about (lib/tools/question-search.ts), a little more for each other tool that fits, and the question's own words break ties.
 */
export function questionGuides(guides: GuideCard[], query: string): GuideCard[] {
  const concepts = conceptsIn(query);
  const ws = questionWords(query).filter((w) => w.length >= 4);
  const scored = guides.map((g) => {
    const toolScores = g.tools.map((t) => conceptScore(toolKey(t), concepts)).filter((x) => x > 0);
    const c = toolScores.length ? Math.max(...toolScores) + 0.5 * (toolScores.length - 1) : 0;
    const text = norm([g.title, g.summary, g.keywords.join(" ")].join(" "));
    return { g, c, w: ws.filter((w) => text.includes(w)).length };
  });
  const top = Math.max(0, ...scored.map((x) => x.c));
  return scored
    .filter((x) => (top > 0 ? x.c >= top / 2 && x.c > 0 : x.w > 0))
    .sort((a, b) => b.c - a.c || b.w - a.w || a.g.title.localeCompare(b.g.title))
    .map((x) => x.g);
}

/** The guide list for a search: every word matching first; a study question that matches no guide's words is read for what it asks. */
export function findGuides(guides: GuideCard[], query: string, category: string | "all", categoryName: (id: string) => string): { results: GuideCard[]; asQuestion: boolean } {
  const exact = searchGuides(guides, query, category, categoryName);
  if (exact.length || !query.trim() || !isGuideQuestion(query)) return { results: exact, asQuestion: false };
  const inCategory = guides.filter((g) => category === "all" || g.category === category);
  return { results: questionGuides(inCategory, query), asQuestion: true };
}

export const countByCategory = (guides: GuideCard[]): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const g of guides) out[g.category] = (out[g.category] ?? 0) + 1;
  return out;
};

/** The category in a query string such as ?category=biostatistics, or "all" when it is missing or unknown. */
export function categoryFromSearch(search: string, valid: string[]): string {
  const c = new URLSearchParams(search).get("category");
  return c && valid.includes(c) ? c : "all";
}
