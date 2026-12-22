import { unzipSync, strFromU8 } from "fflate";
import { XMLParser } from "fast-xml-parser";
import { safeHref, validateDoc, type Doc, type DocNode, type Mark } from "./doc";

// Turning a Word file (.docx) into a Writing document (plan PR 38). Runs in the browser, so the file never leaves the device until it is
// saved as a document. Kept: headings, paragraphs, bold, italic, underline, strike-through, superscript and subscript, links, line
// breaks, bulleted and numbered lists, and tables. Left out, and counted so the person is told: pictures, text boxes, comments,
// footnotes and tracked changes that were never accepted (deletions are dropped, insertions kept). Citations from Zotero, EndNote or
// Mendeley arrive as the plain text Word shows; they can be linked to the project's references afterwards.

export type DocxImport = { doc: Doc; title: string | null; words: number; leftOut: { pictures: number; textBoxes: number; footnotes: number; comments: number } };
export class DocxImportError extends Error { name = "DocxImportError"; }

type X = Record<string, unknown>;
const MAX_DOCX_BYTES = 25 * 1024 * 1024;

const parser = new XMLParser({ preserveOrder: true, ignoreAttributes: false, attributeNamePrefix: "", trimValues: false, parseTagValue: false, processEntities: true, htmlEntities: false });

const tagOf = (n: X): string | null => Object.keys(n).find((k) => k !== ":@") ?? null;
const kids = (n: X): X[] => { const t = tagOf(n); const v = t ? n[t] : null; return Array.isArray(v) ? (v as X[]) : []; };
const attrs = (n: X): Record<string, string> => (n[":@"] as Record<string, string>) ?? {};
const child = (n: X, tag: string): X | undefined => kids(n).find((c) => tagOf(c) === tag);
const textOf = (n: X): string => kids(n).map((c) => (typeof c["#text"] === "string" ? (c["#text"] as string) : "")).join("");
const on = (n: X | undefined): boolean => { if (!n) return false; const v = attrs(n)["w:val"]; return v === undefined || !["0", "false", "none"].includes(v); };

type Numbering = Map<string, Map<number, "bullet" | "ordered">>;

function readNumbering(xml: string | null): Numbering {
  const out: Numbering = new Map();
  if (!xml) return out;
  const root = (parser.parse(xml) as X[]).find((n) => tagOf(n) === "w:numbering");
  if (!root) return out;
  const abstract = new Map<string, Map<number, "bullet" | "ordered">>();
  for (const a of kids(root).filter((n) => tagOf(n) === "w:abstractNum")) {
    const levels = new Map<number, "bullet" | "ordered">();
    for (const lvl of kids(a).filter((n) => tagOf(n) === "w:lvl")) {
      const fmt = attrs(child(lvl, "w:numFmt") ?? {})["w:val"];
      levels.set(Number(attrs(lvl)["w:ilvl"]) || 0, fmt === "bullet" || fmt === "none" || !fmt ? "bullet" : "ordered");
    }
    abstract.set(attrs(a)["w:abstractNumId"], levels);
  }
  for (const n of kids(root).filter((x) => tagOf(x) === "w:num")) {
    const absId = attrs(child(n, "w:abstractNumId") ?? {})["w:val"];
    out.set(attrs(n)["w:numId"], abstract.get(absId) ?? new Map());
  }
  return out;
}

function readStyles(xml: string | null): Map<string, string> {
  // Style id → style name, so localized ids ("berschrift1") still match by name ("heading 1").
  const out = new Map<string, string>();
  if (!xml) return out;
  const root = (parser.parse(xml) as X[]).find((n) => tagOf(n) === "w:styles");
  for (const s of root ? kids(root).filter((n) => tagOf(n) === "w:style") : []) {
    const name = attrs(child(s, "w:name") ?? {})["w:val"];
    if (name) out.set(attrs(s)["w:styleId"], name.toLowerCase());
  }
  return out;
}

function readRels(xml: string | null): Map<string, string> {
  const out = new Map<string, string>();
  if (!xml) return out;
  const root = (parser.parse(xml) as X[]).find((n) => tagOf(n) === "Relationships");
  for (const r of root ? kids(root) : []) if (tagOf(r) === "Relationship") out.set(attrs(r).Id, attrs(r).Target);
  return out;
}

/** The heading level a paragraph style stands for, or 0. Title counts as level 1. */
export function headingLevel(styleId: string | undefined, styles: Map<string, string>): number {
  if (!styleId) return 0;
  const name = styles.get(styleId) ?? styleId.toLowerCase();
  if (name === "title") return 1;
  const m = name.match(/^heading\s*([1-9])$/) ?? styleId.match(/^Heading([1-9])$/);
  return m ? Math.min(4, Number(m[1])) : 0;
}

type Ctx = { styles: Map<string, string>; numbering: Numbering; rels: Map<string, string>; leftOut: DocxImport["leftOut"]; title: string | null };

function runMarks(rPr: X | undefined): Mark[] {
  if (!rPr) return [];
  const m: Mark[] = [];
  if (on(child(rPr, "w:b"))) m.push({ type: "bold" });
  if (on(child(rPr, "w:i"))) m.push({ type: "italic" });
  const u = child(rPr, "w:u");
  if (u && attrs(u)["w:val"] !== "none") m.push({ type: "underline" });
  if (on(child(rPr, "w:strike")) || on(child(rPr, "w:dstrike"))) m.push({ type: "strike" });
  const va = attrs(child(rPr, "w:vertAlign") ?? {})["w:val"];
  if (va === "superscript") m.push({ type: "superscript" });
  if (va === "subscript") m.push({ type: "subscript" });
  return m;
}

/** The inline content of a paragraph: text runs with marks, line breaks and links. Field instructions are skipped, their results kept. */
function inlines(p: X, ctx: Ctx): DocNode[] {
  const out: DocNode[] = [];
  let inInstr = false;
  const push = (text: string, marks: Mark[]) => {
    if (!text) return;
    const last = out[out.length - 1];
    if (last?.type === "text" && JSON.stringify(last.marks ?? []) === JSON.stringify(marks)) last.text += text;
    else out.push(marks.length ? { type: "text", text, marks } : { type: "text", text });
  };
  const walk = (nodes: X[], link: Mark | null) => {
    for (const n of nodes) {
      const t = tagOf(n);
      if (t === "w:r") {
        const marks = [...runMarks(child(n, "w:rPr")), ...(link ? [link] : [])];
        for (const c of kids(n)) {
          const ct = tagOf(c);
          if (ct === "w:fldChar") { const ty = attrs(c)["w:fldCharType"]; if (ty === "begin") inInstr = true; else if (ty === "separate" || ty === "end") inInstr = false; }
          else if (ct === "w:instrText" || inInstr) continue;
          else if (ct === "w:t") push(textOf(c), marks);
          else if (ct === "w:tab") push(" ", marks);
          else if (ct === "w:br" || ct === "w:cr") { if (attrs(c)["w:type"] !== "page") out.push({ type: "hardBreak" }); }
          else if (ct === "w:drawing" || ct === "w:pict" || ct === "w:object") { if (/txbx|textbox/i.test(JSON.stringify(c).slice(0, 4000))) ctx.leftOut.textBoxes++; else ctx.leftOut.pictures++; }
          else if (ct === "w:footnoteReference" || ct === "w:endnoteReference") ctx.leftOut.footnotes++;
          else if (ct === "w:commentReference") ctx.leftOut.comments++;
          else if (ct === "w:sym") push("•", marks);
        }
      } else if (t === "w:hyperlink") {
        const target = ctx.rels.get(attrs(n)["r:id"]);
        const href = safeHref(target);
        walk(kids(n), href ? { type: "link", attrs: { href } } : link);
      } else if (t === "w:ins" || t === "w:smartTag" || t === "w:fldSimple" || t === "w:sdt" || t === "w:sdtContent" || t === "w:customXml") {
        walk(kids(n), link);
      } else if (t === "w:del" || t === "w:moveFrom") {
        continue;
      }
    }
  };
  walk(kids(p), null);
  // Trim the paragraph's outer spaces; a paragraph of only spaces becomes empty.
  const first = out.find((n) => n.type === "text"), lastT = [...out].reverse().find((n) => n.type === "text");
  if (first) first.text = first.text!.replace(/^\s+/, "");
  if (lastT) lastT.text = lastT.text!.replace(/\s+$/, "");
  return out.filter((n) => n.type !== "text" || n.text);
}

type ListItemRef = { numId: string; level: number; node: DocNode };

function paragraphBlock(p: X, ctx: Ctx): { block: DocNode | null; list?: ListItemRef } {
  const pPr = child(p, "w:pPr");
  const styleId = attrs(child(pPr ?? {}, "w:pStyle") ?? {})["w:val"];
  const content = inlines(p, ctx);
  const level = headingLevel(styleId, ctx.styles);
  const plain = content.map((c) => c.text ?? "").join("").trim();
  if (level) {
    if ((ctx.styles.get(styleId ?? "") ?? styleId?.toLowerCase()) === "title" && !ctx.title && plain) { ctx.title = plain.slice(0, 200); return { block: null }; }
    return { block: plain ? { type: "heading", attrs: { level }, content: content.filter((c) => c.type !== "hardBreak") } : null };
  }
  const numPr = child(pPr ?? {}, "w:numPr");
  const numId = attrs(child(numPr ?? {}, "w:numId") ?? {})["w:val"];
  const para: DocNode = content.length ? { type: "paragraph", content } : { type: "paragraph" };
  if (numId && numId !== "0") return { block: null, list: { numId, level: Number(attrs(child(numPr!, "w:ilvl") ?? {})["w:val"]) || 0, node: para } };
  const quote = /quote/.test(ctx.styles.get(styleId ?? "") ?? "");
  return { block: quote && content.length ? { type: "blockquote", content: [para] } : para };
}

/** Builds nested lists from consecutive numbered paragraphs. */
function buildList(items: ListItemRef[], ctx: Ctx): DocNode {
  const kind = (it: ListItemRef) => (ctx.numbering.get(it.numId)?.get(it.level) ?? "bullet") === "ordered" ? "orderedList" : "bulletList";
  const make = (start: number, level: number): [DocNode, number] => {
    const list: DocNode = { type: kind(items[start]), content: [] };
    let i = start;
    while (i < items.length && items[i].level >= level) {
      if (items[i].level > level) {
        const [sub, next] = make(i, items[i].level);
        const last = list.content![list.content!.length - 1];
        if (last) last.content!.push(sub); else list.content!.push({ type: "listItem", content: [{ type: "paragraph" }, sub] });
        i = next;
      } else {
        list.content!.push({ type: "listItem", content: [items[i].node] });
        i++;
      }
    }
    return [list, i];
  };
  return make(0, Math.min(...items.map((it) => it.level)))[0];
}

function tableBlock(tbl: X, ctx: Ctx): DocNode | null {
  const rows: DocNode[] = [];
  for (const tr of kids(tbl).filter((n) => tagOf(n) === "w:tr").slice(0, 200)) {
    const header = !!child(child(tr, "w:trPr") ?? {}, "w:tblHeader") || rows.length === 0;
    const cells: DocNode[] = [];
    for (const tc of kids(tr).filter((n) => tagOf(n) === "w:tc").slice(0, 30)) {
      const tcPr = child(tc, "w:tcPr");
      const vMerge = child(tcPr ?? {}, "w:vMerge");
      if (vMerge && attrs(vMerge)["w:val"] !== "restart") continue; // a continuation of a merged cell above
      const span = Number(attrs(child(tcPr ?? {}, "w:gridSpan") ?? {})["w:val"]) || 1;
      const blocks = body(kids(tc), ctx).filter((b) => b.type === "paragraph" || b.type === "bulletList" || b.type === "orderedList");
      cells.push({ type: header && rows.length === 0 ? "tableHeader" : "tableCell", attrs: { colspan: Math.min(30, span), rowspan: 1 }, content: blocks.length ? blocks : [{ type: "paragraph" }] });
    }
    if (cells.length) rows.push({ type: "tableRow", content: cells });
  }
  return rows.length ? { type: "table", content: rows } : null;
}

function body(nodes: X[], ctx: Ctx): DocNode[] {
  const out: DocNode[] = [];
  let pending: ListItemRef[] = [];
  const flush = () => { if (pending.length) { out.push(buildList(pending, ctx)); pending = []; } };
  for (const n of nodes) {
    const t = tagOf(n);
    if (t === "w:p") {
      const r = paragraphBlock(n, ctx);
      if (r.list) { if (pending.length && pending[0].numId !== r.list.numId && r.list.level === 0) flush(); pending.push(r.list); continue; }
      flush();
      if (r.block) out.push(r.block);
    } else if (t === "w:tbl") {
      flush();
      const tb = tableBlock(n, ctx);
      if (tb) out.push(tb);
    } else if (t === "w:sdt" || t === "w:sdtContent" || t === "w:customXml") {
      flush();
      out.push(...body(kids(n), ctx));
    }
  }
  flush();
  // Runs of empty paragraphs become one, and none at the start or the end.
  return out.filter((b, i, all) => !(b.type === "paragraph" && !b.content?.length && (i === 0 || i === all.length - 1 || (all[i - 1].type === "paragraph" && !all[i - 1].content?.length))));
}

export function docxToDoc(bytes: Uint8Array): DocxImport {
  if (bytes.byteLength > MAX_DOCX_BYTES) throw new DocxImportError("That Word file is larger than 25 MB.");
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, { filter: (f) => /^word\/(document|styles|numbering)\.xml$|^word\/_rels\/document\.xml\.rels$/.test(f.name) && f.originalSize < 50 * 1024 * 1024 });
  } catch {
    throw new DocxImportError("That file is not a Word document (.docx). Older .doc files need saving as .docx in Word first.");
  }
  const main = files["word/document.xml"];
  if (!main) throw new DocxImportError("That file is not a Word document (.docx).");
  const read = (name: string) => (files[name] ? strFromU8(files[name]) : null);
  const ctx: Ctx = { styles: readStyles(read("word/styles.xml")), numbering: readNumbering(read("word/numbering.xml")), rels: readRels(read("word/_rels/document.xml.rels")), leftOut: { pictures: 0, textBoxes: 0, footnotes: 0, comments: 0 }, title: null };
  const root = (parser.parse(strFromU8(main)) as X[]).find((n) => tagOf(n) === "w:document");
  const bodyNode = root ? child(root, "w:body") : undefined;
  if (!bodyNode) throw new DocxImportError("That Word document has no text.");
  const blocks = body(kids(bodyNode), ctx);
  const doc = validateDoc({ type: "doc", content: blocks });
  let words = 0;
  const count = (n: DocNode) => { if (n.text) words += n.text.split(/\s+/).filter(Boolean).length; n.content?.forEach(count); };
  doc.content.forEach(count);
  return { doc, title: ctx.title, words, leftOut: ctx.leftOut };
}
