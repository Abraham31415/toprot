import { countWords, type Doc, type DocNode } from "./doc";
import type { Section } from "./templates";

// Manuscript from the report (plan PR 44): an article cut from the dissertation, review report or study report. Each of the
// journal template's main headings takes the matching chapter of the report (its text, subheadings, linked tables, linked figures and
// citations, all as they are), and a heading with no matching chapter stays empty for the person to write. Chapters an article has no
// place for (the literature review, the declaration, the appendices) are listed so the person knows what was left out.

export type ChapterKind = "abstract" | "introduction" | "methods" | "results" | "discussion" | "conclusion";

const textOf = (n: DocNode): string => n.text ?? (n.content ?? []).map(textOf).join("");

/** What a heading is about, from its words: "Chapter 4: Findings" is results, "Discussion of findings" is discussion. */
export function chapterKind(title: string): ChapterKind | null {
  // Chapter numbers come as digits, words ("Chapter four") or Roman numerals ("Chapter IV").
  const t = title.toLowerCase()
    .replace(/^chapter\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten|[ivxl]+)\b\s*[:.\-–]?\s*/, "").trim();
  if (/^(abstract|summary)\b/.test(t)) return "abstract";
  if (/discussion/.test(t)) return "discussion";
  if (/conclusion|recommendation/.test(t)) return "conclusion";
  if (/method|materials/.test(t)) return "methods";
  if (/^(results|findings)\b/.test(t)) return "results";
  if (/^(introduction|background)\b/.test(t)) return "introduction";
  return null;
}

type Chapter = { title: string; level: number; body: DocNode[] };

/** The report's top-level chapters: each level-1 heading with everything under it until the next. */
export function chapters(doc: Doc): { chapters: Chapter[]; before: DocNode[] } {
  const out: Chapter[] = [];
  const before: DocNode[] = [];
  for (const n of doc.content) {
    if (n.type === "heading" && Number(n.attrs?.level) === 1) out.push({ title: textOf(n).trim(), level: 1, body: [] });
    else if (out.length) out[out.length - 1].body.push(n);
    else before.push(n);
  }
  return { chapters: out, before };
}

const isEmpty = (body: DocNode[]) => body.every((n) => n.type === "paragraph" && !textOf(n).trim());

export function cutArticle(source: Doc, target: Section[]): { doc: Doc; used: string[]; leftOut: string[] } {
  const { chapters: chs } = chapters(source);
  const byKind = new Map<ChapterKind, Chapter>();
  for (const c of chs) { const k = chapterKind(c.title); if (k && !byKind.has(k) && !isEmpty(c.body)) byKind.set(k, c); }
  const content: DocNode[] = [];
  const used = new Set<string>();
  let skipUnder = false;
  for (const s of target) {
    if (s.level === 1) {
      const k = chapterKind(s.title);
      const c = k ? byKind.get(k) : undefined;
      content.push({ type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: s.title }] });
      if (c && !used.has(c.title)) {
        // The chapter's own text and subheadings replace the template's subheadings for this part.
        content.push(...structuredClone(c.body));
        used.add(c.title);
        skipUnder = true;
      } else {
        content.push({ type: "paragraph" });
        skipUnder = false;
      }
    } else if (!skipUnder) {
      content.push({ type: "heading", attrs: { level: s.level }, content: [{ type: "text", text: s.title }] }, { type: "paragraph" });
    }
  }
  return {
    doc: { type: "doc", content },
    used: [...used],
    leftOut: chs.filter((c) => !used.has(c.title) && !isEmpty(c.body)).map((c) => c.title),
  };
}

/** Each figure's stored path, rewritten for the new document, and the copies to make. Figures live under <user>/<manuscript>/<file>. */
export function moveFigures(doc: Doc, fromId: string, toId: string): { doc: Doc; copies: { from: string; to: string }[] } {
  const copies: { from: string; to: string }[] = [];
  const walk = (n: DocNode): DocNode => {
    if (n.type === "figure" && typeof n.attrs?.path === "string") {
      const parts = n.attrs.path.split("/");
      if (parts.length === 3 && parts[1] === fromId) {
        const to = `${parts[0]}/${toId}/${parts[2]}`;
        copies.push({ from: n.attrs.path, to });
        return { ...n, attrs: { ...n.attrs, path: to } };
      }
    }
    return n.content ? { ...n, content: n.content.map(walk) } : n;
  };
  return { doc: { type: "doc", content: doc.content.map(walk) }, copies };
}

/** Words in each main part of the new article, for the summary shown after cutting. */
export function partWords(doc: Doc): { title: string; words: number }[] {
  const { chapters: chs } = chapters(doc);
  return chs.map((c) => ({ title: c.title, words: countWords({ type: "doc", content: c.body }) }));
}
