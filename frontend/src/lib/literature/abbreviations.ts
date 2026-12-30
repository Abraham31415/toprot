import { isPlainQuestion } from "./plain-question";
import type { Work } from "./types";

// A short abbreviation in a search can stand for several things: "ROP" finds retinopathy of prematurity, roll-over protective structures
// and recent-onset psychosis. This reads what the papers a search found say it stands for ("retinopathy of prematurity (ROP)"), so the
// researcher can pick the one they mean. Nothing is guessed and no search is changed unless they pick. Pure; no AI call.

export type Meaning = { phrase: string; papers: number };
export type Ambiguous = { term: string; meanings: Meaning[] };

const NOT_TERMS = new Set(["AND", "OR", "NOT"]);
const MAX_MEANINGS = 4;
/** A meaning far rarer than the main one is a stray use, not a reason to ask. */
const MIN_SHARE = 0.05;

const plain = (s: string) => s.toLowerCase().replace(/[‐‑‒–—-]/g, " ").replace(/\s+/g, " ").trim();
/** One key for the spellings of a phrase: hyphens, plurals and endings aside ("roll-over protection structures" and "rollover protective structure"). */
const keyOf = (phrase: string) => plain(phrase).split(" ").map((w) => w.slice(0, 5).replace(/s$/, "")).join("").replace(/[^\p{L}\p{N}]/gu, "");

/** Short terms in the keywords that could be abbreviations, outside quotation marks. Lower case ones are checked against the papers later. */
function candidates(keywords: string): string[] {
  const words = keywords.replace(/"[^"]*"/g, " ").match(/(?<![\p{L}\p{N}-])\p{L}[\p{L}\p{N}]{1,5}(?![\p{L}\p{N}*-])/gu) ?? [];
  return [...new Set(words)].filter((w) => !NOT_TERMS.has(w) && (/^[A-Z][A-Za-z0-9]*[A-Z0-9]$/.test(w) || /^[a-z]{2,5}$/.test(w)));
}

/**
 * The phrase before "(ABC)" that ABC shortens, or null (Schwartz and Hearst's rule: read backwards, each letter is found in order, and
 * the first letter starts a word).
 */
export function longForm(before: string, abbr: string): string | null {
  const letters = abbr.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  // Only the same sentence, and no more words than the abbreviation could cover.
  const clause = before.split(/[.;:()[\]]\s|[()[\]]/).pop() ?? "";
  const words = clause.trim().split(/\s+/).slice(-Math.min(letters.length + 5, letters.length * 2));
  const text = words.join(" ");
  const low = text.toLowerCase();
  let at = low.length;
  for (let i = letters.length - 1; i >= 0; i--) {
    at--;
    while (at >= 0 && (low[at] !== letters[i] || (i === 0 && at > 0 && /[\p{L}\p{N}]/u.test(low[at - 1])))) at--;
    if (at < 0) return null;
  }
  const phrase = text.slice(at).replace(/[,\s]+$/, "").trim();
  const count = phrase.split(/[\s-]+/).length;
  return count >= 2 && phrase.length > abbr.length + 2 && phrase.length <= 90 ? phrase : null;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** What the papers say each abbreviation in the keywords stands for, when they give more than one meaning. The first such abbreviation only. */
export function ambiguousTerm(keywords: string, works: Pick<Work, "title" | "abstract">[]): Ambiguous | null {
  const texts = works.map((w) => `${w.title}. ${w.abstract ?? ""}`);
  const typed = plain(keywords);
  for (const term of candidates(keywords)) {
    const isLower = term === term.toLowerCase();
    // "age" or "care" in the papers' own running text is a word, not an abbreviation.
    if (isLower && texts.some((t) => new RegExp(`(?<![\\p{L}\\p{N}])${term}(?![\\p{L}\\p{N}])`, "u").test(t))) continue;
    const defined = new RegExp(`\\(\\s*(${escape(term.toUpperCase())})(?:s|S)?\\s*[),;]`, "g");
    const groups = new Map<string, { papers: number; forms: Map<string, number> }>();
    for (const text of texts) {
      const here = new Map<string, string>();
      const hay = isLower || term === term.toUpperCase() ? text : text.replace(new RegExp(`\\(\\s*${escape(term)}`, "g"), `(${term.toUpperCase()}`);
      for (const m of hay.matchAll(defined)) {
        const phrase = longForm(hay.slice(Math.max(0, m.index - 160), m.index), term);
        if (phrase) here.set(keyOf(phrase), phrase);
      }
      for (const [k, phrase] of here) {
        const g = groups.get(k) ?? { papers: 0, forms: new Map() };
        g.papers++;
        const form = plain(phrase);
        g.forms.set(form, (g.forms.get(form) ?? 0) + 1);
        groups.set(k, g);
      }
    }
    const most = Math.max(0, ...[...groups.values()].map((g) => g.papers));
    const meanings = [...groups.values()].filter((g) => g.papers >= most * MIN_SHARE).sort((a, b) => b.papers - a.papers)
      .map((g) => ({ phrase: [...g.forms].sort((a, b) => b[1] - a[1])[0][0], papers: g.papers })).slice(0, MAX_MEANINGS);
    // Already spelled out by the researcher: nothing to ask.
    if (meanings.some((m) => typed.includes(m.phrase))) continue;
    if (meanings.length > 1) return { term, meanings };
  }
  return null;
}

/** The keywords with the abbreviation replaced by the meaning chosen: as a phrase where the keywords use search syntax, as plain words otherwise. */
export function withMeaning(keywords: string, term: string, phrase: string): string {
  const syntax = !isPlainQuestion(keywords) && /["()[\]*]|\b(AND|OR|NOT)\b/.test(keywords);
  const whole = new RegExp(`"[^"]*"|(?<![\\p{L}\\p{N}-])${escape(term)}(?![\\p{L}\\p{N}*-])`, "gu");
  return keywords.replace(whole, (m) => (m.startsWith('"') ? m : syntax ? `"${phrase}"` : phrase));
}
