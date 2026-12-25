// Where each citation of a protocol Background part goes. A part is plain text with the references it cites; an AI draft also keeps,
// for each sentence it wrote, the references that sentence relies on (an "anchor": the sentence's words and its reference ids). When
// the part is placed in Writing or the protocol download, each citation goes inside the sentence it supports, before its full stop,
// in the document's citation style, never as a group of its own after the part. Pure functions, so they can be tested.

/** One sentence of a part and the references it cites. `loc` holds a printed page per reference, when the draft knew it. */
export type FieldCite = { s: string; ids: string[]; loc?: Record<string, string> };

export type CiteItem = { id: string; locator?: string };
/** A paragraph as text runs and citations, in order. */
export type CitedSegment = { text: string } | { cite: CiteItem[] };

const MAX_ANCHORS = 80;
const MAX_ANCHOR_CHARS = 2000;
const ID_RE = /^[0-9A-Za-z-]{1,64}$/;

/** Stored anchors as a clean list: known shape, unique ids, at most MAX_ANCHORS. Anything else is dropped. */
export function cleanCites(raw: unknown): FieldCite[] {
  if (!Array.isArray(raw)) return [];
  const out: FieldCite[] = [];
  for (const c of raw) {
    if (!c || typeof c !== "object") continue;
    const x = c as Record<string, unknown>;
    const s = typeof x.s === "string" ? x.s.replace(/\s+/g, " ").trim().slice(0, MAX_ANCHOR_CHARS) : "";
    const ids = Array.isArray(x.ids) ? [...new Set(x.ids.filter((i): i is string => typeof i === "string" && ID_RE.test(i)))].slice(0, 12) : [];
    if (!s || !ids.length) continue;
    const loc: Record<string, string> = {};
    if (x.loc && typeof x.loc === "object" && !Array.isArray(x.loc)) {
      for (const [k, v] of Object.entries(x.loc as Record<string, unknown>)) if (ids.includes(k) && typeof v === "string" && v.trim()) loc[k] = v.trim().slice(0, 40);
    }
    out.push({ s, ids, ...(Object.keys(loc).length ? { loc } : {}) });
    if (out.length >= MAX_ANCHORS) break;
  }
  return out;
}

// ---- Sentences ----

// Words that end with a full stop without ending the sentence.
const ABBREV = new Set(["al", "e.g", "i.e", "eg", "ie", "vs", "fig", "figs", "dr", "mr", "mrs", "ms", "prof", "no", "nos", "approx", "ca", "cf", "st", "vol", "pp", "p", "ref", "refs", "resp", "dept", "univ", "jan", "feb", "mar", "apr", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec"]);

/** Where each sentence of a text starts and ends, as [start, end) offsets. "et al.", "e.g.", initials and decimals do not split. */
export function sentenceSpans(text: string): [number, number][] {
  const out: [number, number][] = [];
  let start = 0;
  const re = /[.!?]+["'\u201d\u2019)\]]*(?=\s+["'\u201c\u2018(\[]?[A-Z0-9\u00c0-\u024f])/g;
  for (const m of text.matchAll(re)) {
    const end = m.index! + m[0].length;
    if (m[0][0] === ".") {
      const word = /([A-Za-z][A-Za-z.]*)$/.exec(text.slice(start, m.index!))?.[1] ?? "";
      if (ABBREV.has(word.toLowerCase()) || /^[A-Z]$/.test(word)) continue;
    }
    out.push([start, end]);
    start = end;
  }
  if (text.slice(start).trim()) out.push([start, text.length]);
  return out.map(([a, b]) => { while (a < b && /\s/.test(text[a])) a++; while (b > a && /\s/.test(text[b - 1])) b--; return [a, b] as [number, number]; }).filter(([a, b]) => b > a);
}

/** A paragraph split into sentences, each with its own final punctuation. */
export function splitSentences(paragraph: string): string[] {
  const p = paragraph.replace(/\s+/g, " ").trim();
  return sentenceSpans(p).map(([a, b]) => p.slice(a, b));
}

/**
 * Where a citation for a claim goes in the claim's text: after its last word, before the full stop (or ! or ?), any closing quote or
 * bracket after it, and trailing spaces. A claim with no final punctuation takes the citation at its end.
 */
export function citeOffset(text: string): number {
  const m = /\s*(?:[.!?]+["'\u201d\u2019)\]]*)?\s*$/.exec(text);
  return m ? m.index : text.length;
}

/**
 * A sentence cut where its citation goes: the words, then the final punctuation. A sentence that ends inside a closing quote or
 * bracket ('... "avoidable."') keeps the quote with its words and takes the full stop after the citation: '"avoidable" (Smith, 2020).'
 */
export function citeSplit(sentence: string): { body: string; end: string } {
  const t = sentence.trimEnd();
  const m = /^(.*?)\s*([.!?]+)(["'\u201d\u2019)\]]*)$/.exec(t);
  if (!m) return { body: t, end: "" };
  return { body: m[1] + m[3], end: m[2] };
}

/** Paragraphs of a part: blank lines separate paragraphs; single line breaks are spaces. */
export const partParagraphs = (text: string): string[] =>
  text.replace(/\r\n?/g, "\n").split(/\n\s*\n/).map((p) => p.replace(/\s*\n\s*/g, " ").trim()).filter(Boolean);

const norm = (s: string) =>
  s.normalize("NFKC").toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, " ").replace(/[\s.!?]+$/, "").trim();

const FIGURE = /\d{1,3}(?:[ ,\u00a0\u202f\u2009]\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g;
const isYear = (n: string) => /^\d{4}$/.test(n) && Number(n) >= 1900 && Number(n) <= 2100;

/**
 * The figures in a text, as plain digits ("536 899" and "536,899" both give "536899"). Years and whole numbers up to 10 are left
 * out: they say nothing about which paper a sentence relies on.
 */
export function figuresIn(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(FIGURE)) {
    const n = m[0].replace(/[ ,\u00a0\u202f\u2009]/g, "");
    if (isYear(n) || (/^\d+$/.test(n) && Number(n) <= 10)) continue;
    out.push(n);
  }
  return [...new Set(out)];
}

const distinctive = (n: string) => (n.includes(".") ? n.replace(".", "").length >= 2 : n.length >= 3);

const words = (s: string) => new Set(norm(s).match(/[\p{L}\p{N}]{4,}/gu) ?? []);
function overlap(a: string, b: string): number {
  const x = words(a), y = words(b);
  if (!x.size || !y.size) return 0;
  let hit = 0;
  for (const w of x) if (y.has(w)) hit++;
  return hit / Math.max(x.size, y.size);
}

/**
 * The sentence an anchor belongs to, as an index into `sentences`, or -1. First the same words; then the one sentence holding all of
 * the anchor's figures (the author may have reworded around them); then a sentence that still shares most of its words. Never a
 * sentence that lacks one of the anchor's figures, so a figure is never cited to a paper it did not come from.
 */
export function anchorSentence(anchor: string, sentences: string[]): number {
  const a = norm(anchor);
  const exact = sentences.findIndex((s) => norm(s) === a);
  if (exact >= 0) return exact;
  const figs = figuresIn(anchor);
  const hasFigs = (s: string) => { const f = new Set(figuresIn(s)); return figs.every((n) => f.has(n)); };
  const contains = sentences.findIndex((s) => { const n = norm(s); return a.length >= 20 && (n.includes(a) || (n.length >= 20 && a.includes(n))) && hasFigs(s); });
  if (contains >= 0) return contains;
  if (figs.length) {
    const withFigs = sentences.map((s, i) => (hasFigs(s) ? i : -1)).filter((i) => i >= 0);
    if (withFigs.length === 1) return withFigs[0];
  }
  let best = -1, score = 0.6;
  sentences.forEach((s, i) => { const o = overlap(anchor, s); if (o >= score && hasFigs(s)) { best = i; score = o; } });
  return best;
}

export type PlaceInput = {
  text: string;
  /** Every reference the part cites. */
  refs: string[];
  cites?: FieldCite[];
  /** Figures found in each reference's own title and abstract, for parts written before anchors were kept. */
  refFigures?: Record<string, string[]>;
};

/**
 * The part as paragraphs of text and citations, each citation inside the sentence it supports, before its full stop. A reference
 * with no anchor that still fits goes with every sentence holding a figure found in its own abstract; one that fits no sentence (a
 * reference picked by hand, with no sentence chosen) goes in the part's last sentence, before its full stop. Never a paragraph of
 * citations alone.
 */
export function placeCitations({ text, refs, cites = [], refFigures = {} }: PlaceInput): CitedSegment[][] {
  const paras = partParagraphs(text).map(splitSentences).filter((p) => p.length);
  if (!paras.length) return [];
  const flat = paras.flat();
  const known = new Set(refs);
  const at: CiteItem[][] = flat.map(() => []);
  const add = (i: number, id: string, locator?: string) => { if (!at[i].some((c) => c.id === id)) at[i].push(locator ? { id, locator } : { id }); };
  const placed = new Set<string>();
  for (const c of cites) {
    const i = anchorSentence(c.s, flat);
    if (i < 0) continue;
    for (const id of c.ids) if (known.has(id)) { add(i, id, c.loc?.[id]); placed.add(id); }
  }
  const rest = refs.filter((id) => !placed.has(id));
  const left: string[] = [];
  for (const id of rest) {
    // Only figures unlikely to turn up by chance in another paper: three digits or more, or a decimal.
    const figs = new Set((refFigures[id] ?? []).filter(distinctive));
    const hits = figs.size ? flat.map((s, i) => (figuresIn(s).some((n) => figs.has(n)) ? i : -1)).filter((i) => i >= 0) : [];
    if (hits.length) for (const i of hits) add(i, id); else left.push(id);
  }
  for (const id of left) add(flat.length - 1, id);
  let k = 0;
  return paras.map((sentences) => {
    const out: CitedSegment[] = [];
    sentences.forEach((s, j) => {
      const items = at[k++];
      const lead = j > 0 ? " " : "";
      if (!items.length) { out.push({ text: lead + s }); return; }
      const { body, end } = citeSplit(s);
      out.push({ text: `${lead}${body} ` }, { cite: items }, { text: end || "." });
    });
    return merge(out);
  });
}

function merge(segs: CitedSegment[]): CitedSegment[] {
  const out: CitedSegment[] = [];
  for (const s of segs) {
    const last = out[out.length - 1];
    if ("text" in s && last && "text" in last) last.text += s.text; else out.push("text" in s ? { text: s.text } : s);
  }
  return out;
}

/** Anchors for drafted sentences: each sentence that cites a saved reference, with its ids and printed pages. */
export function anchorsFrom(sentences: { text: string; refIds: string[]; locators?: Record<string, string> }[]): FieldCite[] {
  return cleanCites(sentences.filter((s) => s.refIds.length).map((s) => ({ s: s.text, ids: s.refIds, ...(s.locators ? { loc: s.locators } : {}) })));
}

/**
 * Moves one reference of a part to the sentence the author chose (`sentence`), or to no sentence (null), so it goes at the end of the
 * part. Every other anchor stays as it was.
 */
export function moveCitation(cites: FieldCite[], id: string, sentence: string | null): FieldCite[] {
  const out = cites.map((c) => ({ ...c, ids: c.ids.filter((x) => x !== id), ...(c.loc ? { loc: Object.fromEntries(Object.entries(c.loc).filter(([k]) => k !== id)) } : {}) }))
    .filter((c) => c.ids.length);
  if (!sentence) return out;
  const same = out.find((c) => norm(c.s) === norm(sentence));
  if (same) same.ids.push(id); else out.push({ s: sentence, ids: [id] });
  return out;
}

/** For each reference, the index of the first sentence of the part it is cited in, or -1 when it goes at the end. */
export function citedSentenceOf(text: string, refs: string[], cites: FieldCite[]): Record<string, number> {
  const flat = partParagraphs(text).flatMap(splitSentences);
  const out: Record<string, number> = {};
  for (const c of cites) {
    const i = anchorSentence(c.s, flat);
    if (i < 0) continue;
    for (const id of c.ids) if (refs.includes(id) && !(id in out)) out[id] = i;
  }
  for (const id of refs) if (!(id in out)) out[id] = -1;
  return out;
}
