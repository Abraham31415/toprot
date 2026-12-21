import type { Doc, DocNode } from "./doc";

// Tables numbered like figures (plan PR 42). On export each top-level table gets "Table N." in order: put in front of the bold title
// line just above it (the way linked tables and most journal templates set a table's title), or as its own bold line when there is
// none. A title that already starts "Table 3" is left as the author wrote it. The document in the editor is not changed.

const plain = (n: DocNode): string => n.text ?? (n.content ?? []).map(plain).join("");
const allBold = (p: DocNode) => {
  const texts = (p.content ?? []).filter((c) => c.type === "text");
  return texts.length > 0 && texts.every((t) => (t.marks ?? []).some((m) => m.type === "bold"));
};

export function numberTables(doc: Doc): Doc {
  let n = 0;
  const out: DocNode[] = [];
  for (const block of doc.content) {
    if (block.type !== "table") { out.push(block); continue; }
    n++;
    const prev = out[out.length - 1];
    if (prev?.type === "paragraph" && allBold(prev) && plain(prev).trim()) {
      if (!/^table\s+\d+/i.test(plain(prev).trim())) out[out.length - 1] = { ...prev, content: [{ type: "text", text: `Table ${n}. `, marks: [{ type: "bold" }] }, ...(prev.content ?? [])] };
    } else {
      out.push({ type: "paragraph", content: [{ type: "text", text: `Table ${n}.`, marks: [{ type: "bold" }] }] });
    }
    out.push(block);
  }
  return { ...doc, content: out };
}
