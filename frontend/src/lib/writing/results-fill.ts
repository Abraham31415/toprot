import type { Doc, DocNode } from "./doc";
import { objectiveHeading } from "./report-sections";

// Results that fill themselves in (dissertations and reports). Each saved Data Studio result linked to a study objective is placed once,
// linked, at the end of that objective's section in the Results (or Findings) chapter; "Update" then keeps it current. A result the
// writer removed is not placed again: the document remembers what it placed (doc.attrs.resultsPlaced). Pure, so it can be tested; the
// editor side is components/writing/results-fill.ts.

export type FillItem = { key: string; nodes: DocNode[] };
export type FillGroup = { label: string; description: string; items: FillItem[] };
export type Insert = { index: number; nodes: DocNode[] };

const plain = (n: DocNode): string => n.text ?? (n.content ?? []).map(plain).join("");
const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
const level = (n: DocNode | undefined) => (n?.type === "heading" ? Number(n.attrs?.level ?? 2) : 0);
const isEmptyPara = (n: DocNode | undefined) => n?.type === "paragraph" && !plain(n).trim();
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The Results (or Findings) chapter: its top-level heading and where the chapter ends. Null when the document has none. */
export function resultsChapter(doc: Doc): { heading: number; end: number } | null {
  const heading = doc.content.findIndex((n) => level(n) === 1 && /\b(results?|findings)\b/i.test(plain(n)) && !/dissemination|discussion/i.test(plain(n)));
  if (heading < 0) return null;
  let end = heading + 1;
  while (end < doc.content.length && level(doc.content[end]) !== 1) end++;
  return { heading, end };
}

/** One objective's section inside the chapter: a heading that starts with its label ("Specific objective 1") or names it. */
export function objectiveSection(doc: Doc, chapter: { heading: number; end: number }, label: string, description = ""): { heading: number; end: number } | null {
  const byLabel = label.trim() ? new RegExp(`^\\s*${escape(label.trim())}(?![0-9])`, "i") : null;
  const desc = norm(description);
  for (let i = chapter.heading + 1; i < chapter.end; i++) {
    const n = doc.content[i];
    const l = level(n);
    if (!l) continue;
    const text = plain(n);
    if ((byLabel && byLabel.test(text)) || (desc.length >= 12 && norm(text).includes(desc))) {
      let end = i + 1;
      while (end < chapter.end && !(level(doc.content[end]) && level(doc.content[end]) <= l)) end++;
      return { heading: i, end };
    }
  }
  return null;
}

/** Where to add to a section: at its end, before any empty paragraphs the template left there. */
function endOf(doc: Doc, start: number, end: number): number {
  let at = end;
  while (at - 1 > start && isEmptyPara(doc.content[at - 1])) at--;
  return at;
}

/** Where an objective's drafted text goes: the end of its section in the Results chapter, or null when there is none. */
export function objectiveInsertIndex(doc: Doc, label: string, description = ""): number | null {
  const chapter = resultsChapter(doc);
  const sec = chapter && objectiveSection(doc, chapter, label, description);
  return sec ? endOf(doc, sec.heading, sec.end) : null;
}

/**
 * The results in a document, as keys: a linked table by its analysis's series of re-runs and its table number (so an older run of the
 * same analysis counts), and a linked figure by its chart.
 */
export function resultKeysIn(doc: { content?: DocNode[] }, seriesOf: Map<string, string>): Set<string> {
  const out = new Set<string>();
  const walk = (n: DocNode) => {
    const a = n.attrs ?? {};
    if (n.type === "table" && typeof a.linkedAnalysis === "string") {
      const s = seriesOf.get(a.linkedAnalysis);
      if (s) out.add(`t:${s}:${Number(a.linkedTable ?? 0)}`);
      return;
    }
    if (n.type === "figure" && typeof a.linkedChart === "string") { out.add(`c:${a.linkedChart}`); return; }
    n.content?.forEach(walk);
  };
  (doc.content ?? []).forEach(walk);
  return out;
}

/**
 * Where each objective's new results go. An objective with a section gets them at its end; one without gets a heading of its own at
 * the end of the chapter, in objective order. Inserts come last first, so they can be applied one after another.
 */
export function planInsertions(doc: Doc, groups: FillGroup[]): { inserts: Insert[]; placed: string[]; noChapter: boolean } {
  const chapter = resultsChapter(doc);
  const todo = groups.filter((g) => g.items.length);
  if (!chapter) return { inserts: [], placed: [], noChapter: todo.length > 0 };
  const at = new Map<number, DocNode[]>();
  const add = (index: number, nodes: DocNode[]) => at.set(index, [...(at.get(index) ?? []), ...nodes]);
  const chapterEnd = endOf(doc, chapter.heading, chapter.end);
  const placed: string[] = [];
  for (const g of todo) {
    const sec = objectiveSection(doc, chapter, g.label, g.description);
    const nodes = g.items.flatMap((i) => i.nodes);
    if (sec) add(endOf(doc, sec.heading, sec.end), nodes);
    else add(chapterEnd, [objectiveHeading(g.label, g.description), ...nodes]);
    placed.push(...g.items.map((i) => i.key));
  }
  const inserts = [...at.entries()].sort((a, b) => b[0] - a[0]).map(([index, nodes]) => ({ index, nodes }));
  return { inserts, placed, noChapter: false };
}

/** Drafts written from results that have since been re-run: the ids they name are no longer the newest run of their series. */
export function isOutdated(analyses: string[], newest: Set<string>, known: Set<string>): boolean {
  return analyses.some((id) => known.has(id) && !newest.has(id));
}

/** How many AI drafts the document still holds, not yet accepted. */
export function countAiDrafts(doc: { content?: DocNode[] }): number {
  let n = 0;
  const walk = (x: DocNode) => { if (x.type === "aiDraft") { n++; return; } x.content?.forEach(walk); };
  (doc.content ?? []).forEach(walk);
  return n;
}
