import { embedTexts, embeddingsEnabled } from "../pdf/embed";
import { rankByWordsAndMeaning } from "../writing/rank";
import { MIN_SIMILARITY } from "../pdf/hybrid";
import type { Work } from "./types";

// Server only. Puts a page of combined results in order of how closely each paper's title and abstract match what was searched, by
// shared words and, when embeddings are configured, by meaning (the ranking Writing uses for saved references). Nothing is dropped.
// The embedding service gets one short try, so a slow or busy one costs a search about two seconds at most per request and the words
// alone decide.

const EMBED_TIMEOUT_MS = 2000;
const quickEmbed: typeof embedTexts = (texts, type) => embedTexts(texts, type, fetch, { attempts: 1, timeoutMs: EMBED_TIMEOUT_MS });

/** The words a search is about: no operators, and nothing the search asked to leave out. */
export function rankingText(raw: string): string {
  return raw.replace(/\bNOT\s+(\([^)]*\)|"[^"]*"|\S+)/g, " ").replace(/\b(AND|OR)\b/g, " ").replace(/["()[\]*]/g, " ").replace(/\s+/g, " ").trim();
}

export async function rankWorks(searched: string, works: Work[]): Promise<Work[]> {
  const query = rankingText(searched);
  if (!query || works.length < 2) return works;
  const items = works.map((w, i) => ({ id: String(i), text: `${w.title}\n${w.abstract ?? ""}`, w }));
  const ranked = await rankByWordsAndMeaning(query, items, { limit: items.length, embed: embeddingsEnabled() ? quickEmbed : null, fill: true });
  return ranked.map((r) => r.item.w);
}

/** What a project is about, for ordering its searches. Only `title` is sent to be matched by meaning; `words` stay on this server. */
export type ProjectTopic = { title: string; words: string };

/** The most the project can move a paper, as a share of the list. The search's own order always counts more. */
const PROJECT_WEIGHT = 0.8;
/** How far above "unrelated" (MIN_SIMILARITY) a paper's meaning has to be to count as fully on the project's topic. */
const CLOSE = 0.25;

/** Words of four letters or more in lower case, and shorter abbreviations as written, so "ROP" is not "ROPS" or "rope". */
const topicWords = (s: string) => new Set([...(s.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []), ...(s.match(/(?<![\p{L}\p{N}])[A-Z][A-Z0-9]{1,5}(?![\p{L}\p{N}])/gu) ?? [])]);

/**
 * How much of the topic each text covers, 0 to 1. A word most of the results contain counts for little, since it says nothing about any
 * one of them. Topic words found in no result still count towards the whole, so a search on another subject scores low throughout.
 */
export function topicOverlap(topic: string, texts: string[]): number[] {
  const wanted = [...topicWords(topic)], sets = texts.map(topicWords);
  if (!wanted.length || !texts.length) return texts.map(() => 0);
  const rarity = (n: number) => Math.log((1 + texts.length) / (1 + n));
  const weights = wanted.map((w) => { const n = sets.filter((s) => s.has(w)).length; return { w, value: rarity(n), n }; });
  // A few words shared is already a close match: nobody's abstract repeats a whole protocol.
  const enough = Math.max(1e-9, weights.map((x) => (x.n ? x.value : rarity(1))).sort((a, b) => b - a).slice(0, 4).reduce((a, b) => a + b, 0));
  return sets.map((s) => Math.min(1, weights.reduce((n, x) => n + (s.has(x.w) ? x.value : 0), 0) / enough));
}

/** As rankWorks, then moves papers close to the project's topic up. Every paper stays in the list, and a search on another subject keeps its order. */
export async function rankWorksForProject(searched: string, works: Work[], topic: ProjectTopic, embed: typeof embedTexts | null = embeddingsEnabled() ? quickEmbed : null): Promise<Work[]> {
  const bySearch = await rankWorks(searched, works);
  if (bySearch.length < 2) return bySearch;
  const items = bySearch.map((w, i) => ({ id: String(i), text: `${w.title}\n${w.abstract ?? ""}` }));
  const words = topicOverlap(`${topic.title} ${topic.words}`, items.map((x) => x.text));
  let near: number[] | null = null;
  if (embed && topic.title.trim()) {
    const meaning = new Map((await rankByWordsAndMeaning(topic.title, items, { limit: items.length, embed, fill: true })).map((r) => [r.item.id, r.meaning]));
    const all = items.map((x) => meaning.get(x.id) ?? null);
    if (all.every((m) => m !== null)) near = all.map((m) => Math.min(1, Math.max(0, (m! - MIN_SIMILARITY) / CLOSE)));
  }
  const score = (i: number) => 1 - i / bySearch.length + PROJECT_WEIGHT * (near ? (words[i] + near[i]) / 2 : words[i]);
  return bySearch.map((w, i) => ({ w, s: score(i), i })).sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.w);
}
