import type { Doc, DocNode } from "./doc";

// Tables numbered like figures (plan PR 42). On export each top-level table gets "Table N." in order: put in front of the bold title
// line just above it (the way linked tables and most journal templates set a table's title), or as its own bold line when there is
// none. A title that already starts "Table 3" is left as the author wrote it. The document in the editor is not changed.
// A table placed from the protocol (inside a protocol block) is numbered only when it has a bold title line just above it, so a list
// of abbreviations is not counted as a table, while the sample allocation, budget and timeline are.
// A title line given a number here is marked (attrs.caption = "table") on the exported copy, so the Word export can make its number a
// field that Word's list of tables picks up.

const plain = (n: DocNode): string => n.text ?? (n.content ?? []).map(plain).join("");
const allBold = (p: DocNode) => {
  const texts = (p.content ?? []).filter((c) => c.type === "text");
  return texts.length > 0 && texts.every((t) => (t.marks ?? []).some((m) => m.type === "bold"));
};
const isTitle = (p: DocNode | undefined): p is DocNode => p?.type === "paragraph" && allBold(p) && !!plain(p).trim();

export function numberTables(doc: Doc): Doc {
  let n = 0;
  const number = (title: DocNode): DocNode =>
    /^table\s+\d+/i.test(plain(title).trim())
      ? title
      : { ...title, attrs: { ...title.attrs, caption: "table" }, content: [{ type: "text", text: `Table ${n}. `, marks: [{ type: "bold" }] }, ...(title.content ?? [])] };
  const inBlock = (block: DocNode): DocNode => {
    const kids: DocNode[] = [];
    for (const c of block.content ?? []) {
      const prev = kids[kids.length - 1];
      if (c.type === "table" && isTitle(prev)) { n++; kids[kids.length - 1] = number(prev); }
      kids.push(c);
    }
    return { ...block, content: kids };
  };
  const out: DocNode[] = [];
  for (const block of doc.content) {
    if (block.type === "protocolBlock") { out.push(inBlock(block)); continue; }
    if (block.type !== "table") { out.push(block); continue; }
    n++;
    const prev = out[out.length - 1];
    if (isTitle(prev)) out[out.length - 1] = number(prev);
    else out.push({ type: "paragraph", attrs: { caption: "table" }, content: [{ type: "text", text: `Table ${n}.`, marks: [{ type: "bold" }] }] });
    out.push(block);
  }
  return { ...doc, content: out };
}

const FRONT_PAGES = /^(declaration|approval|certification|dedication|acknowledg(e)?ments?|copyright)\b/i;
const isTop = (b: DocNode | undefined) => b?.type === "heading" && Number(b.attrs?.level ?? 1) === 1;

/**
 * Where the table of contents (and the lists of tables and figures) go: after any declaration, approval, dedication or
 * acknowledgements pages at the very start, as a thesis or proposal sets them out, or at the start when there are none.
 */
export function contentsIndex(doc: Doc): number {
  let at = 0;
  while (isTop(doc.content[at]) && FRONT_PAGES.test(plain(doc.content[at]).trim())) {
    // A front page runs to the next top-level heading.
    let j = at + 1;
    while (j < doc.content.length && !isTop(doc.content[j])) j++;
    at = j;
  }
  return at;
}
