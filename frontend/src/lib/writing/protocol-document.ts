import type { Doc, DocNode } from "./doc";

// Assembling the full protocol document in Writing (reorganisation plan, PR 14): chapter two goes in from the literature review
// document, and the conceptual framework's picture goes under its heading. Pure functions, so they can be tested.

const headingText = (n: DocNode) => (n.content ?? []).map((c) => c.text ?? "").join("").trim().toLowerCase();

/** Index of the first heading whose text starts with `start` (case ignored), or -1. */
export function findHeading(doc: Doc, start: string): number {
  const s = start.toLowerCase();
  return doc.content.findIndex((n) => n.type === "heading" && headingText(n).startsWith(s));
}

/**
 * Chapter two's text under the protocol's "Chapter two" heading: its headings one level lower (so they sit under the chapter), and
 * pictures left out with their captions kept as text, since a picture belongs to its own document. The empty line the template put
 * under the heading is replaced. Returns the document unchanged when there is no such heading or chapter two is empty.
 */
export function insertChapterTwo(doc: Doc, review: Doc): Doc {
  const at = findHeading(doc, "chapter two");
  const body = review.content.flatMap((n): DocNode[] => {
    // The review's own reference list heading would become the protocol's first References heading, and exports put the list there.
    if (n.type === "heading" && /^(references?|bibliography|reference list)\s*:?$/i.test(headingText(n))) return [];
    if (n.type === "heading") return [{ ...n, attrs: { ...n.attrs, level: Math.min(3, Number(n.attrs?.level ?? 1) + 1) } }];
    if (n.type === "figure") {
      const caption = String(n.attrs?.caption ?? "").trim();
      return caption ? [{ type: "paragraph", content: [{ type: "text", text: `[Figure: ${caption}]` }] }] : [];
    }
    return [n];
  }).filter((n) => !(n.type === "paragraph" && !n.content?.length));
  if (at < 0 || !body.length) return doc;
  const next = doc.content[at + 1];
  const skip = next && next.type === "paragraph" && !next.content?.length ? 1 : 0;
  return { ...doc, content: [...doc.content.slice(0, at + 1), ...body, ...doc.content.slice(at + 1 + skip)] };
}

/**
 * The conceptual framework's picture under its heading, after the framework text placed from the protocol. Returns null when the
 * document has no Conceptual framework heading.
 */
export function insertFrameworkFigure(doc: Doc, figure: { path: string; width: number; height: number }): Doc | null {
  const at = findHeading(doc, "conceptual framework");
  if (at < 0) return null;
  let pos = at + 1;
  while (pos < doc.content.length && doc.content[pos].type === "protocolBlock") pos++;
  const node: DocNode = { type: "figure", attrs: { path: figure.path, alt: "Conceptual framework diagram", caption: "Conceptual framework", width: figure.width, height: figure.height } };
  return { ...doc, content: [...doc.content.slice(0, pos), node, ...doc.content.slice(pos)] };
}

/**
 * The researcher's further appendices (lib/protocol/extra-appendices.ts), each under its own heading numbered after the template's
 * appendices ("Appendix 7: LOCS III grading"), at the end of the document. Ordinary text, not linked to the protocol, since it is
 * the researcher's own wording; a picture is added under the heading in Writing.
 */
export function appendExtraAppendices(doc: Doc, list: { title: string; text: string }[]): Doc {
  if (!list.length) return doc;
  const numbers = doc.content.filter((n) => n.type === "heading").map((n) => /^appendix\s+(\d+)\b/.exec(headingText(n))?.[1]).filter(Boolean).map(Number);
  let n = numbers.length ? Math.max(...numbers) : 0;
  const added: DocNode[] = list.flatMap((a) => {
    n++;
    const paras = a.text.split(/\n\s*\n/).map((x) => x.replace(/\s*\n\s*/g, " ").trim()).filter(Boolean);
    return [
      { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: `Appendix ${n}: ${a.title || "Further appendix"}` }] },
      ...(paras.length ? paras.map((t): DocNode => ({ type: "paragraph", content: [{ type: "text", text: t }] })) : [{ type: "paragraph" } as DocNode]),
    ];
  });
  return { ...doc, content: [...doc.content, ...added] };
}
