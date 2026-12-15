// Merges word search and meaning search results into one list (reciprocal rank fusion: a passage ranked high by either search comes
// first, and one found by both comes before one found by only one).

export type WordHit = { document_id: string; page: number; idx?: number; chunk_id?: number; headline: string; rank: number };
export type MeaningHit = { chunk_id: number; document_id: string; page: number; idx: number; text: string; similarity: number };
export type MergedHit = { documentId: string; page: number; headline: string; score: number; match: "words" | "meaning" | "both" };

const K = 60;
/** Meaning matches below this similarity are dropped: they are rarely about the question. */
export const MIN_SIMILARITY = 0.3;

/** A short passage for a meaning-only match: the start of the passage, cut at a word. */
export function snippet(text: string, max = 260): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const sp = cut.lastIndexOf(" ");
  return `${(sp > max * 0.6 ? cut.slice(0, sp) : cut).trim()}...`;
}

/** A stored passage with its text, as both search functions return it. */
export type ChunkRow = { chunk_id: number; document_id: string; page: number; idx: number; text: string };

/**
 * Reciprocal rank fusion of full passages (for feeding an AI call), keyed by passage id: a passage found by both searches comes first.
 * Meaning matches below MIN_SIMILARITY are dropped.
 */
export function fuseChunks(words: ChunkRow[], meaning: (ChunkRow & { similarity: number })[], limit: number): ChunkRow[] {
  const score = new Map<number, { row: ChunkRow; s: number }>();
  const add = (r: ChunkRow, i: number) => {
    const prev = score.get(r.chunk_id);
    if (prev) prev.s += 1 / (K + i + 1);
    else score.set(r.chunk_id, { row: { chunk_id: r.chunk_id, document_id: r.document_id, page: r.page, idx: r.idx, text: r.text }, s: 1 / (K + i + 1) });
  };
  words.forEach(add);
  meaning.filter((m) => m.similarity >= MIN_SIMILARITY).forEach(add);
  return [...score.values()].sort((a, b) => b.s - a.s || a.row.chunk_id - b.row.chunk_id).slice(0, limit).map((x) => x.row);
}

export function mergeHits(words: WordHit[], meaning: MeaningHit[], limit = 40): MergedHit[] {
  const byKey = new Map<string, MergedHit>();
  // Word hits carry no chunk id, so passages are matched by document and page; a page's best word hit stands for it.
  const key = (d: string, p: number) => `${d}:${p}`;
  words.forEach((w, i) => {
    const k = key(w.document_id, w.page);
    const prev = byKey.get(k);
    if (prev) { prev.score += 0.1 / (K + i + 1); return; }
    byKey.set(k, { documentId: w.document_id, page: w.page, headline: w.headline, score: 1 / (K + i + 1), match: "words" });
  });
  meaning.filter((m) => m.similarity >= MIN_SIMILARITY).forEach((m, i) => {
    const k = key(m.document_id, m.page);
    const prev = byKey.get(k);
    if (prev) {
      if (prev.match === "words") { prev.match = "both"; prev.score += 1 / (K + i + 1); }
      else prev.score += 0.1 / (K + i + 1);
      return;
    }
    byKey.set(k, { documentId: m.document_id, page: m.page, headline: snippet(m.text), score: 1 / (K + i + 1), match: "meaning" });
  });
  return [...byKey.values()].sort((a, b) => b.score - a.score || a.documentId.localeCompare(b.documentId) || a.page - b.page).slice(0, limit);
}
