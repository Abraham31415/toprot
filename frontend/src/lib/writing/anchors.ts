// Anchors for comments on manuscript text. A comment remembers the passage it is about as a text quote: the exact words, plus up to
// 32 characters either side. It never changes the manuscript, so a supervisor who cannot edit can still comment on a passage, and
// the passage is found again after the text around it is edited. If the exact words are gone, the comment is shown as "the text
// it was on has changed", with the quote, rather than being attached to the wrong place.

export type Anchor = { exact: string; prefix?: string; suffix?: string };

export const MAX_EXACT = 1000;
const CONTEXT = 32;

/**
 * The text of a document as one string, with a map from each character back to its document position. Text blocks are separated
 * by a newline that maps to no position. Inline atoms (citations) contribute no characters. Works on a ProseMirror node.
 */
export type TextIndex = { text: string; pos: number[] };

type PMNodeLike = {
  isTextblock: boolean; isText: boolean; text?: string | null; nodeSize: number;
  descendants: (f: (node: PMNodeLike, pos: number) => boolean | void) => void;
};

export function buildTextIndex(doc: PMNodeLike): TextIndex {
  let text = "";
  const pos: number[] = [];
  let first = true;
  doc.descendants((node, at) => {
    if (node.isTextblock) {
      if (!first) { text += "\n"; pos.push(-1); }
      first = false;
      return true;
    }
    if (node.isText) {
      const t = node.text ?? "";
      for (let i = 0; i < t.length; i++) { text += t[i]; pos.push(at + i); }
      return false;
    }
    return true;
  });
  return { text, pos };
}

const norm = (s: string) => s.replace(/\s+/g, " ");

/** The anchor for the characters [start, end) of the index, or null if that range holds no visible text. */
export function anchorFor(index: TextIndex, start: number, end: number): Anchor | null {
  const exact = index.text.slice(start, end);
  if (!exact.trim()) return null;
  const trimmedLead = exact.length - exact.trimStart().length, trimmedTail = exact.length - exact.trimEnd().length;
  const s = start + trimmedLead, e = end - trimmedTail;
  return {
    exact: norm(index.text.slice(s, e)).slice(0, MAX_EXACT),
    prefix: norm(index.text.slice(Math.max(0, s - CONTEXT), s)),
    suffix: norm(index.text.slice(e, e + CONTEXT)),
  };
}

/** Character range of a document range [from, to). */
export function charRange(index: TextIndex, from: number, to: number): [number, number] | null {
  let s = -1, e = -1;
  for (let i = 0; i < index.pos.length; i++) {
    const p = index.pos[i];
    if (p < 0) continue;
    if (p >= from && p < to) { if (s < 0) s = i; e = i + 1; }
  }
  return s < 0 ? null : [s, e];
}

/** How many characters agree, reading outwards from the passage: the end of the prefix and the start of the suffix. */
function contextScore(text: string, start: number, end: number, a: Anchor): number {
  let score = 0;
  const pre = a.prefix ?? "", suf = a.suffix ?? "";
  const before = norm(text.slice(Math.max(0, start - pre.length - 8), start));
  for (let i = 1; i <= Math.min(pre.length, before.length) && pre[pre.length - i] === before[before.length - i]; i++) score++;
  const after = norm(text.slice(end, end + suf.length + 8));
  for (let i = 0; i < Math.min(suf.length, after.length) && suf[i] === after[i]; i++) score++;
  return score;
}

/**
 * Finds the anchor's passage. Whitespace differences are ignored. Where the words occur more than once, the occurrence whose
 * surrounding text matches best wins. Returns the character range, or null when the words are no longer in the text.
 */
export function findAnchor(index: TextIndex, a: Anchor): [number, number] | null {
  const exact = norm(a.exact).trim();
  if (!exact) return null;
  // Search a whitespace-normalised copy, keeping a map back to the original characters.
  let flat = "";
  const back: number[] = [];
  for (let i = 0; i < index.text.length; i++) {
    const ch = /\s/.test(index.text[i]) ? " " : index.text[i];
    if (ch === " " && flat.endsWith(" ")) continue;
    flat += ch; back.push(i);
  }
  let best: [number, number] | null = null, bestScore = -1;
  for (let at = flat.indexOf(exact); at >= 0; at = flat.indexOf(exact, at + 1)) {
    const start = back[at], end = back[at + exact.length - 1] + 1;
    const score = contextScore(index.text, start, end, a);
    if (score > bestScore) { best = [start, end]; bestScore = score; }
  }
  return best;
}

/** Document positions [from, to) for a character range of the index. */
export function docRange(index: TextIndex, [s, e]: [number, number]): [number, number] | null {
  let from = -1, to = -1;
  for (let i = s; i < e; i++) if (index.pos[i] >= 0) { from = index.pos[i]; break; }
  for (let i = e - 1; i >= s; i--) if (index.pos[i] >= 0) { to = index.pos[i] + 1; break; }
  return from < 0 || to <= from ? null : [from, to];
}

export function isAnchor(v: unknown): v is Anchor {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  if (Object.keys(o).some((k) => !["exact", "prefix", "suffix"].includes(k))) return false;
  if (typeof o.exact !== "string" || !o.exact.trim() || o.exact.length > MAX_EXACT) return false;
  for (const k of ["prefix", "suffix"]) if (o[k] !== undefined && (typeof o[k] !== "string" || (o[k] as string).length > 80)) return false;
  return true;
}
