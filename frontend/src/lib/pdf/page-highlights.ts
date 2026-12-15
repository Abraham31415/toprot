// Places saved highlights on the rendered PDF page. Runs in the browser with pdf.js text items, and is pure so it can be tested.
//
// A saved highlight is the quote the user selected (in the Text view or on the page). It is found again among the page's own text items,
// ignoring case, spaces, line breaks, hyphens and ligatures (the extracted text and the text items can differ in all of those), and each
// item it covers becomes a box. Nothing is drawn when the quote cannot be found: a highlight is never placed on text that is not there.

/** The parts of a pdf.js text item used here. */
export type PageTextItem = { str: string; transform: number[]; width: number; fontName?: string };
/** The page's own box in PDF units (pdf.js viewport.rawDims). */
export type PageBox = { pageWidth: number; pageHeight: number; pageX: number; pageY: number };
/** A box in percent of the page width and height, so it stays in place at every zoom level. */
export type HighlightBox = { left: number; top: number; width: number; height: number };

const LIGATURES: Record<string, string> = { "ﬀ": "ff", "ﬁ": "fi", "ﬂ": "fl", "ﬃ": "ffi", "ﬄ": "ffl", "ﬅ": "st", "ﬆ": "st" };
const SKIP = /[\s­​-‍﻿\-‐-―−]/;
const ELLIPSIS = /\s*(?:\.{3}|…)\s*/;
/** Shortest fragment (letters and digits only, spaces removed) that is matched: shorter ones would match by chance. */
export const MIN_FOLDED = 10;

function fold(ch: string): string {
  if (SKIP.test(ch)) return "";
  if (LIGATURES[ch]) return LIGATURES[ch];
  if (/[‘’‛]/.test(ch)) return "'";
  if (/[“”„]/.test(ch)) return '"';
  return ch.toLowerCase();
}

/** Lower-cases, drops spaces, hyphens and dashes, expands ligatures. */
export function foldText(s: string): string {
  let out = "";
  for (const ch of s) out += fold(ch);
  return out;
}

export type ItemRange = { item: number; start: number; end: number };

/**
 * Finds a quote among the page's text items. A quote may skip text with "..." if each fragment appears in order.
 * Returns, for every item the quote covers, the character range inside that item; null if any fragment is missing or too short.
 */
export function locateInItems(items: string[], quote: string): ItemRange[] | null {
  let hay = "";
  const where: { item: number; at: number }[] = [];
  items.forEach((str, item) => {
    for (let at = 0; at < str.length; at++) {
      const f = fold(str[at]);
      for (const c of f) { hay += c; where.push({ item, at }); }
    }
  });
  const fragments = quote.trim().split(ELLIPSIS).map((f) => foldText(f).replace(/^["'.,;:]+|["'.,;:]+$/g, "")).filter(Boolean);
  if (!fragments.length) return null;
  const ranges = new Map<number, ItemRange>();
  let from = 0;
  for (const f of fragments) {
    if (f.length < MIN_FOLDED) return null;
    const at = hay.indexOf(f, from);
    if (at < 0) return null;
    for (let i = at; i < at + f.length; i++) {
      const w = where[i];
      const r = ranges.get(w.item);
      if (!r) ranges.set(w.item, { item: w.item, start: w.at, end: w.at + 1 });
      else { r.start = Math.min(r.start, w.at); r.end = Math.max(r.end, w.at + 1); }
    }
    from = at + f.length;
  }
  return [...ranges.values()].sort((a, b) => a.item - b.item);
}

/**
 * Boxes for the given item ranges, in percent of the page. Uses the same geometry as pdf.js's text layer: the item's transform from
 * PDF space to page space, its font height, and the font's ascent. pdf.js gives no per-character positions, so part of an item is placed by
 * its share of the item's width: measured with `measure` (text width in any font, for proportional spacing) or, without it, by character count.
 * Rotated text is skipped.
 */
export function boxesFor(items: PageTextItem[], ranges: ItemRange[], box: PageBox, ascentOf: (fontName?: string) => number = () => 0.8, measure?: (text: string) => number): HighlightBox[] {
  const out: HighlightBox[] = [];
  const { pageWidth: W, pageHeight: H, pageX, pageY } = box;
  if (!(W > 0) || !(H > 0)) return out;
  for (const r of ranges) {
    const it = items[r.item];
    if (!it || it.transform.length < 6 || !it.str.length) continue;
    const [a, b, c, d, e, f] = it.transform;
    // [1, 0, 0, -1, -pageX, pageY + pageHeight] x transform: PDF space (origin bottom left) to page space (origin top left).
    const r0 = a, r1 = -b, r2 = c, r3 = -d, r4 = e - pageX, r5 = -f + pageY + H;
    if (Math.abs(Math.atan2(r1, r0)) > 0.01) continue;
    const fontHeight = Math.hypot(r2, r3);
    if (!(fontHeight > 0) || !(it.width > 0)) continue;
    const ascent = ascentOf(it.fontName);
    const top = r5 - fontHeight * (ascent > 0 && ascent < 1.5 ? ascent : 0.8);
    const total = measure ? measure(it.str) : 0;
    const frac = (n: number) => (total > 0 ? measure!(it.str.slice(0, n)) / total : n / it.str.length);
    const left = r4 + it.width * frac(r.start);
    const width = it.width * (frac(r.end) - frac(r.start));
    const pct = (v: number, of: number) => Math.round((v / of) * 10000) / 100;
    out.push({ left: pct(left, W), top: pct(top, H), width: pct(width, W), height: pct(fontHeight * 1.15, H) });
  }
  return out;
}
