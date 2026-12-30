import { embedTexts, embeddingsEnabled } from "../pdf/embed";
import { rankByWordsAndMeaning } from "../writing/rank";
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
