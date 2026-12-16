import { countWordsIn, type Doc, type DocNode } from "./doc";

// Writing checks that need no AI: they read the document's structure only and point at places to look again. They never change
// the text and never suggest wording.

/** Sections where claims usually need support from the literature. Matched on the heading text. */
const NEEDS_CITATIONS = /\b(introduction|background|literature review|review of (the )?literature|discussion|problem statement|statement of the problem|justification|rationale|significance)\b/i;
export const MIN_WORDS = 25;

const text = (n: DocNode): string => (n.type === "text" ? n.text ?? "" : n.type === "hardBreak" ? " " : (n.content ?? []).map(text).join(""));
const hasCitation = (n: DocNode): boolean => n.type === "citation" || (n.content ?? []).some(hasCitation);

export type UncitedParagraph = { block: number; section: string; excerpt: string; words: number };

/**
 * Paragraphs of at least MIN_WORDS words, in an introduction, background, literature review or discussion section, that contain
 * no citation. `block` is the paragraph's position among the document's top-level blocks. Text placed from the protocol is
 * skipped, since it describes this study rather than the literature.
 */
export function uncitedParagraphs(doc: Doc): UncitedParagraph[] {
  const out: UncitedParagraph[] = [];
  let section = "";
  let active = false;
  // A section stays active under its own subheadings, until a heading at the same or a higher level starts another section.
  let activeLevel = 0;
  doc.content.forEach((b, i) => {
    if (b.type === "heading") {
      const level = Number(b.attrs?.level ?? 2), t = text(b).trim();
      if (NEEDS_CITATIONS.test(t)) { section = t; active = true; activeLevel = level; }
      else if (!active || level <= activeLevel) { active = false; section = t; }
      return;
    }
    if (!active) return;
    const paragraphs: DocNode[] = b.type === "paragraph" ? [b] : b.type === "blockquote" ? (b.content ?? []).filter((c) => c.type === "paragraph") : [];
    for (const p of paragraphs) {
      const t = text(p).replace(/\s+/g, " ").trim();
      const words = countWordsIn(t);
      if (words >= MIN_WORDS && !hasCitation(p)) out.push({ block: i, section, excerpt: t.length > 140 ? `${t.slice(0, 140)}...` : t, words });
    }
  });
  return out;
}

// ---- Citations, before export ----

/** A figure taken from the literature: a percentage, a rate, an effect size or a count of people. Years alone do not count. */
const STATISTIC = /\d+(?:\.\d+)?\s?%|\bper ?cent\b|\b\d+(?:\.\d+)?[- ]?(?:fold|times)\b|\b(?:a?OR|RR|HR|IRR)\s*[=:]?\s*\d|\b\d[\d,]*(?:\.\d+)?\s+(?:million|billion|people|persons|patients|children|adults|women|men|cases|deaths|infants|newborns|births)\b|\b(?:prevalence|incidence|mortality|rate)\b[^.]{0,60}\d/i;
const MARK = "\u0001";

export type CheckRef = { id: string; title: string; hasAbstract: boolean; hasPdf: boolean };
export type SentenceIssue = { block: number; section: string; sentence: string };
export type CitationCheck = {
  /** Paragraphs in literature sections with no citation (see uncitedParagraphs). */
  paragraphs: UncitedParagraph[];
  /** Sentences in literature sections that give a figure but cite nothing. */
  statistics: SentenceIssue[];
  /** Citations to references that are no longer in the project: they print as (?). */
  missing: { id: string; block: number; sentence: string }[];
  /** Cited references with no abstract and no PDF in the project, so AI tools cannot check what they say. */
  unverifiable: CheckRef[];
  /** References in the project that the manuscript never cites. */
  neverCited: CheckRef[];
};

/** A paragraph's text with each citation as one marker character, and the citation ids in order. */
function marked(p: DocNode): { text: string; ids: string[][] } {
  const ids: string[][] = [];
  const walk = (n: DocNode): string => {
    if (n.type === "citation") { ids.push(((n.attrs?.items as { id: string }[] | undefined) ?? []).map((x) => x.id)); return MARK; }
    if (n.type === "text") return n.text ?? "";
    if (n.type === "hardBreak") return " ";
    return (n.content ?? []).map(walk).join("");
  };
  return { text: walk(p), ids };
}

/** Sentences of a paragraph. A citation right after a full stop belongs to the sentence before it. */
export function sentencesOf(text: string): string[] {
  const out: string[] = [];
  const re = /[.!?]["'”)\]]*\s+(?=[A-Z0-9“"(\u0001])/g;
  let start = 0;
  for (const m of text.matchAll(re)) {
    let end = m.index! + m[0].length;
    if (text[end] === MARK) { while (text[end] === MARK || text[end] === " " || /[.,;]/.test(text[end] ?? "")) end++; }
    out.push(text.slice(start, end).trim());
    start = end;
  }
  if (start < text.length) out.push(text.slice(start).trim());
  return out.filter(Boolean);
}

const shown = (s: string) => s.replace(new RegExp(MARK, "g"), "").replace(/\s+/g, " ").replace(/\s+([.,;:!?])/g, "$1").trim();

/**
 * Everything worth checking about citations before a manuscript is exported or submitted. Plain reading of the document and the
 * project's references; no AI and no changes. Sentences are returned without citation markers, word for word as in the text, so
 * the editor can find and select them.
 */
export function citationCheck(doc: Doc, refs: CheckRef[]): CitationCheck {
  const known = new Map(refs.map((r) => [r.id, r]));
  const cited = new Set<string>();
  const statistics: SentenceIssue[] = [];
  const missing: CitationCheck["missing"] = [];
  let section = "", active = false, activeLevel = 0;
  doc.content.forEach((b, i) => {
    if (b.type === "heading") {
      const level = Number(b.attrs?.level ?? 2), t = text(b).trim();
      if (NEEDS_CITATIONS.test(t)) { section = t; active = true; activeLevel = level; }
      else if (!active || level <= activeLevel) { active = false; section = t; }
      return;
    }
    const paragraphs: DocNode[] = [];
    const collect = (n: DocNode) => { if (n.type === "paragraph") paragraphs.push(n); else (n.content ?? []).forEach(collect); };
    collect(b);
    for (const p of paragraphs) {
      const m = marked(p);
      for (const group of m.ids) for (const id of group) cited.add(id);
      const sentences = sentencesOf(m.text);
      let k = 0;
      for (const s of sentences) {
        const n = (s.match(new RegExp(MARK, "g")) ?? []).length;
        const ids = m.ids.slice(k, k + n).flat();
        k += n;
        for (const id of ids) if (!known.has(id)) missing.push({ id, block: i, sentence: shown(s) });
        if (active && !n && STATISTIC.test(s)) statistics.push({ block: i, section, sentence: shown(s) });
      }
    }
  });
  return {
    paragraphs: uncitedParagraphs(doc),
    statistics,
    missing,
    unverifiable: [...cited].map((id) => known.get(id)).filter((r): r is CheckRef => !!r && !r.hasAbstract && !r.hasPdf),
    neverCited: refs.filter((r) => !cited.has(r.id)),
  };
}

/** How many things a writer should look at before submitting (references never cited are not counted: that may be intended). */
export const citationIssueCount = (c: CitationCheck) => c.statistics.length + c.missing.length + c.unverifiable.length;
