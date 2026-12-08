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
