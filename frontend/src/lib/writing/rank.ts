import { createHash } from "node:crypto";
import { MIN_SIMILARITY } from "../pdf/hybrid";
import { overlapScore } from "./ai";

// Server only. Ranks saved references (or papers found online) against a claim or a section by shared words and, when embeddings
// are configured, by meaning: a reference that says the same thing in other words is found too. The two rankings are merged by
// reciprocal rank fusion, as for PDF passages (lib/pdf/hybrid.ts), so one found by both comes first. Without embeddings, or if the
// embedding service fails, word ranking alone is used, exactly as before.

export type Rankable = { id: string; text: string };
export type Embed = (texts: string[], inputType: "document" | "query") => Promise<number[][]>;
export type Ranked<T> = { item: T; words: number; meaning: number | null; match: "words" | "meaning" | "both" };

const K = 60;
/** At most this many texts are embedded per request, to bound cost and time on very large libraries. */
export const MAX_EMBED = 300;
const MAX_TEXT = 3000;

// Embeddings of reference texts, kept while the server instance is warm so the same library is not embedded on every request.
const cache = new Map<string, number[]>();
const MAX_CACHE = 5000;
const hash = (t: string) => createHash("sha1").update(t).digest("hex");
export function clearEmbeddingCache() { cache.clear(); }

function cosine(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length && i < b.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

async function embedDocuments(texts: string[], embed: Embed): Promise<number[][]> {
  const keys = texts.map(hash);
  const missing = [...new Set(keys.map((k, i) => (cache.has(k) ? -1 : i)).filter((i) => i >= 0))];
  if (missing.length) {
    const vectors = await embed(missing.map((i) => texts[i]), "document");
    missing.forEach((i, j) => cache.set(keys[i], vectors[j]));
    while (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value as string);
  }
  return keys.map((k) => cache.get(k)!);
}

/**
 * The items that bear on `query`, best first. `minWords` is the share of the query's words an item must contain to count as a word
 * match (any overlap when 0). A meaning match must reach MIN_SIMILARITY. Items matching neither are left out, unless `fill` asks
 * for the list to be filled up to `limit` with the rest in word order (for drafting, which may use any saved reference).
 */
export async function rankByWordsAndMeaning<T extends Rankable>(query: string, items: T[], opts: { limit: number; minWords?: number; embed?: Embed | null; fill?: boolean }): Promise<Ranked<T>[]> {
  const minWords = opts.minWords ?? 0;
  const scored = items.map((item) => ({ item, words: overlapScore(query, item.text), meaning: null as number | null }));
  const byWords = scored.filter((s) => s.words > 0 && s.words >= minWords).sort((a, b) => b.words - a.words);

  let byMeaning: typeof scored = [];
  if (opts.embed && items.length && query.trim()) {
    try {
      // The library is embedded in word order, so the best word matches are always among those compared by meaning.
      const pool = [...scored].sort((a, b) => b.words - a.words).slice(0, MAX_EMBED);
      const [q] = await opts.embed([query.slice(0, MAX_TEXT)], "query");
      const vectors = await embedDocuments(pool.map((s) => s.item.text.slice(0, MAX_TEXT)), opts.embed);
      pool.forEach((s, i) => { s.meaning = cosine(q, vectors[i]); });
      byMeaning = pool.filter((s) => (s.meaning ?? 0) >= MIN_SIMILARITY).sort((a, b) => (b.meaning ?? 0) - (a.meaning ?? 0));
    } catch {
      byMeaning = [];
    }
  }

  const fused = new Map<T, { s: (typeof scored)[number]; score: number; inWords: boolean; inMeaning: boolean }>();
  byWords.forEach((s, i) => fused.set(s.item, { s, score: 1 / (K + i + 1), inWords: true, inMeaning: false }));
  byMeaning.forEach((s, i) => {
    const f = fused.get(s.item);
    if (f) { f.score += 1 / (K + i + 1); f.inMeaning = true; }
    else fused.set(s.item, { s, score: 1 / (K + i + 1), inWords: false, inMeaning: true });
  });
  const out: Ranked<T>[] = [...fused.values()]
    .sort((a, b) => b.score - a.score || b.s.words - a.s.words)
    .slice(0, opts.limit)
    .map((f) => ({ item: f.s.item, words: f.s.words, meaning: f.s.meaning, match: f.inWords && f.inMeaning ? "both" : f.inWords ? "words" : "meaning" }));
  if (opts.fill && out.length < opts.limit) {
    const taken = new Set(out.map((r) => r.item));
    for (const s of [...scored].sort((a, b) => b.words - a.words)) {
      if (out.length >= opts.limit) break;
      if (!taken.has(s.item)) out.push({ item: s.item, words: s.words, meaning: s.meaning, match: "words" });
    }
  }
  return out;
}
