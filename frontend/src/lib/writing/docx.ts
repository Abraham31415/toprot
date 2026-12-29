import {
  AlignmentType, LineRuleType, DeletedTextRun, Document, ExternalHyperlink, Footer, FootnoteReference, FootnoteReferenceRun, HeadingLevel, ImageRun, InsertedTextRun, LevelFormat, PageBreak, Paragraph, PageNumber,
  SequentialIdentifier, ShadingType, Table, TableCell, TableOfContents, TableRow, TextRun, WidthType, type IRunOptions,
} from "docx";
import { DEFAULT_LAYOUT, MARGINS, titleLines, titlePageAuthors, type Layout } from "./layout";
import { orcidUrl } from "@/lib/orcid/orcid";
import { referencesHeadingIndex, safeHref, type Doc, type DocNode } from "./doc";
import type { FormattedManuscript } from "./format";
import { contentsIndex, numberTables } from "./numbering";

export type FigureImage = { data: Uint8Array; type: "png" | "jpg" | "gif" };
export type DocxOptions = {
  title: string;
  author?: string;
  bibliographyHeading?: string;
  /** Loads a figure's bytes by storage path. Return null if it cannot be loaded; the caption is still exported. */
  fetchImage?: (path: string) => Promise<FigureImage | null>;
  /** Font, spacing, margins, title page and table of contents. Defaults to ToProt's standard layout. */
  layout?: Layout;
};

const FONT = "Times New Roman";
const HEADINGS = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4];
const MAX_IMG_WIDTH = 600;

const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#38;": "&", "&#60;": "<", "&#62;": ">", "&nbsp;": " ", "&#160;": " " };
const decode = (s: string) => s.replace(/&(?:amp|lt|gt|quot|nbsp|#38|#60|#62|#160);/g, (m) => ENTITIES[m] ?? m).replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)));

type Fmt = { bold?: boolean; italics?: boolean; underline?: boolean; sup?: boolean; sub?: boolean; smallCaps?: boolean };

/** Turns the small subset of HTML that CSL produces (i, b, sup, sub, span with font styles) into Word runs. */
export function htmlToRuns(html: string, base: Fmt = {}, font: string = FONT): TextRun[] {
  return htmlToRunOptions(html, base, font).map((o) => new TextRun(o));
}

/** The runs htmlToRuns makes, as options, so a suggested citation can become tracked runs instead. */
function htmlToRunOptions(html: string, base: Fmt = {}, font: string = FONT): IRunOptions[] {
  const runs: IRunOptions[] = [];
  const stack: Fmt[] = [base];
  const re = /<(\/?)([a-z][a-z0-9]*)\b([^>]*)>|([^<]+)/gi;
  for (const m of html.matchAll(re)) {
    if (m[4] !== undefined) {
      const f = stack[stack.length - 1];
      const text = decode(m[4]);
      if (text) runs.push({ text, font, bold: f.bold, italics: f.italics, underline: f.underline ? {} : undefined, superScript: f.sup, subScript: f.sub, smallCaps: f.smallCaps });
      continue;
    }
    const closing = m[1] === "/", tag = m[2].toLowerCase(), attrs = m[3] ?? "";
    if (tag === "br") { runs.push({ break: 1 }); continue; }
    if (closing) { if (stack.length > 1) stack.pop(); continue; }
    const cur = { ...stack[stack.length - 1] };
    if (tag === "i" || tag === "em") cur.italics = true;
    if (tag === "b" || tag === "strong") cur.bold = true;
    if (tag === "u") cur.underline = true;
    if (tag === "sup") cur.sup = true;
    if (tag === "sub") cur.sub = true;
    if (/font-style:\s*italic/.test(attrs)) cur.italics = true;
    if (/font-weight:\s*bold/.test(attrs)) cur.bold = true;
    if (/font-variant:\s*small-caps/.test(attrs)) cur.smallCaps = true;
    stack.push(cur);
  }
  return runs;
}

/**
 * A reference-list entry as citeproc gives it, made ready for Word: the indentation whitespace around its divs is dropped
 * (Word would keep it as leading spaces) and a numbered style's number ("[1]", "1.") is kept apart from the entry by a space.
 */
export function bibEntryHtml(html: string): string {
  return html
    .replace(/\s*(<\/?div\b[^>]*>)\s*/gi, "$1")
    .replace(/(<div class="csl-left-margin">)([\s\S]*?)\s*<\/div>/i, "$1$2 </div>")
    .trim();
}

export async function buildDocx(source: Doc, fmt: FormattedManuscript | null, opts: DocxOptions): Promise<Document> {
  const doc = numberTables(source);
  const layout = opts.layout ?? DEFAULT_LAYOUT;
  const FONT = layout.font;
  const SIZE = layout.size * 2; // half-points
  let citeIdx = 0, figN = 0, changeId = 0;
  const footnotes: Record<number, { children: Paragraph[] }> = {};
  const orderedRefs: string[] = [];
  const orderedStarts = new Map<string, { level: number; start: number }>();
  const images = new Map<string, FigureImage | null>();

  // Load every figure first so the conversion itself stays synchronous.
  if (opts.fetchImage) {
    const paths: string[] = [];
    const find = (n: DocNode) => { if (n.type === "figure") paths.push(String(n.attrs?.path)); n.content?.forEach(find); };
    doc.content.forEach(find);
    await Promise.all([...new Set(paths)].map(async (p) => { try { images.set(p, await opts.fetchImage!(p)); } catch { images.set(p, null); } }));
  }

  const inline = (n: DocNode, marks: Fmt = {}): (TextRun | ExternalHyperlink | FootnoteReferenceRun | InsertedTextRun | DeletedTextRun)[] => {
    if (n.type === "text") {
      const f: Fmt = { ...marks };
      let href: string | null = null;
      for (const m of n.marks ?? []) {
        if (m.type === "bold") f.bold = true;
        if (m.type === "italic") f.italics = true;
        if (m.type === "underline") f.underline = true;
        if (m.type === "superscript") f.sup = true;
        if (m.type === "subscript") f.sub = true;
        if (m.type === "link") href = safeHref(m.attrs?.href);
      }
      const strike = n.marks?.some((m) => m.type === "strike");
      const code = n.marks?.some((m) => m.type === "code");
      const runOpts = { text: n.text ?? "", font: code ? "Consolas" : FONT, bold: f.bold, italics: f.italics, underline: f.underline || href ? {} : undefined, strike, superScript: f.sup, subScript: f.sub, color: href ? "1F4E9E" : undefined };
      // Suggested edits go to Word as tracked changes, with who made them and when, so they can be accepted or rejected there.
      const change = n.marks?.find((m) => m.type === "deletion") ?? n.marks?.find((m) => m.type === "insertion");
      if (change) {
        const meta = { id: ++changeId, author: String(change.attrs?.name ?? "ToProt"), date: String(change.attrs?.at ?? new Date().toISOString()) };
        return [change.type === "deletion" ? new DeletedTextRun({ ...runOpts, ...meta }) : new InsertedTextRun({ ...runOpts, ...meta })];
      }
      const run = new TextRun(runOpts);
      return [href ? new ExternalHyperlink({ link: href, children: [run] }) : run];
    }
    // A citation or line break added or removed in Suggest edits goes to Word as a tracked change too, like suggested text.
    const change = n.marks?.find((m) => m.type === "deletion") ?? n.marks?.find((m) => m.type === "insertion");
    const track = (o: IRunOptions) => {
      const meta = { id: ++changeId, author: String(change!.attrs?.name ?? "ToProt"), date: String(change!.attrs?.at ?? new Date().toISOString()) };
      return change!.type === "deletion" ? new DeletedTextRun({ ...o, ...meta }) : new InsertedTextRun({ ...o, ...meta });
    };
    if (n.type === "hardBreak") return [change ? track({ break: 1 }) : new TextRun({ break: 1 })];
    if (n.type === "citation") {
      const label = fmt?.labels[citeIdx++] ?? "";
      if (!label) {
        const missing = { text: "[missing reference]", font: FONT, color: "B00020" };
        return [change ? track(missing) : new TextRun(missing)];
      }
      if (fmt?.kind === "note") {
        const id = Object.keys(footnotes).length + 1;
        footnotes[id] = { children: [new Paragraph({ children: htmlToRuns(label, {}, FONT) })] };
        // Accepting a deleted note reference in Word removes its footnote with it.
        return [change ? track({ style: "FootnoteReference", children: [new FootnoteReference(id)] }) : new FootnoteReferenceRun(id)];
      }
      const runs = htmlToRunOptions(label, marks, FONT);
      return change ? runs.map(track) : runs.map((o) => new TextRun(o));
    }
    return (n.content ?? []).flatMap((c) => inline(c, marks));
  };
  const inlines = (n: DocNode, marks?: Fmt) => (n.content ?? []).flatMap((c) => inline(c, marks));

  type Block = Paragraph | Table;
  const block = (n: DocNode, listCtx?: { ref: string; level: number; bullet: boolean }): Block[] => {
    switch (n.type) {
      case "paragraph": {
        // With a list of tables, a numbered table title gets its number as a field, which Word's list of tables picks up.
        const first = n.content?.[0];
        const seq = layout.lot && n.attrs?.caption === "table" && /^Table \d+\.\s?$/.test(first?.text ?? "");
        const p = new Paragraph({
          children: seq
            ? [new TextRun({ text: "Table ", bold: true, font: FONT }), new SequentialIdentifier("Table"), new TextRun({ text: first!.text!.endsWith(" ") ? ". " : ".", bold: true, font: FONT }), ...(n.content ?? []).slice(1).flatMap((c) => inline(c))]
            : inlines(n),
          ...(layout.justify && !listCtx ? { alignment: AlignmentType.JUSTIFIED } : {}),
          ...(listCtx ? (listCtx.bullet ? { bullet: { level: listCtx.level } } : { numbering: { reference: listCtx.ref, level: listCtx.level } }) : {}),
        });
        return [p];
      }
      case "heading": return [new Paragraph({ heading: HEADINGS[Math.min(Math.max(Number(n.attrs?.level ?? 2), 1), 4) - 1], children: inlines(n, {}) })];
      case "bulletList":
      case "orderedList": {
        const bullet = n.type === "bulletList";
        let ref = listCtx?.ref ?? "";
        const level = listCtx ? listCtx.level + 1 : 0;
        // Each new numbered list gets its own numbering, starting where the list does ("4. " typed in the editor starts at 4).
        const start = Math.max(1, Math.floor(Number(n.attrs?.start ?? 1)) || 1);
        if (!bullet && !listCtx) { ref = `ol-${orderedRefs.length}`; orderedRefs.push(ref); orderedStarts.set(ref, { level: 0, start }); }
        if (!bullet && listCtx) ref = listCtx.ref;
        if (!bullet && !ref) { ref = `ol-${orderedRefs.length}`; orderedRefs.push(ref); orderedStarts.set(ref, { level: Math.min(level, 5), start }); }
        return (n.content ?? []).flatMap((li) => (li.content ?? []).flatMap((c) => block(c, { ref, level: Math.min(level, 5), bullet })));
      }
      case "blockquote": return (n.content ?? []).flatMap((c) => block(c)).map((b) => b);
      case "protocolBlock":
      case "aiDraft": return (n.content ?? []).flatMap((c) => block(c, listCtx));
      case "codeBlock": return [new Paragraph({ children: [new TextRun({ text: (n.content ?? []).map((c) => c.text ?? "").join(""), font: "Consolas", size: 20 })], shading: { type: ShadingType.CLEAR, fill: "F2F2F2", color: "auto" } })];
      case "horizontalRule": return [new Paragraph({ border: { bottom: { style: "single", size: 6, color: "999999", space: 1 } }, children: [] })];
      case "table": {
        const rows = (n.content ?? []).map((row) => new TableRow({
          children: (row.content ?? []).map((cell) => {
            const kids = (cell.content ?? []).flatMap((c) => block(c));
            const header = cell.type === "tableHeader";
            return new TableCell({
              children: kids.length ? kids : [new Paragraph("")],
              columnSpan: Number(cell.attrs?.colspan ?? 1) > 1 ? Number(cell.attrs?.colspan) : undefined,
              rowSpan: Number(cell.attrs?.rowspan ?? 1) > 1 ? Number(cell.attrs?.rowspan) : undefined,
              shading: header ? { type: ShadingType.CLEAR, fill: "E8E8E8", color: "auto" } : undefined,
              margins: { top: 40, bottom: 40, left: 80, right: 80 },
            });
          }),
          tableHeader: row.content?.[0]?.type === "tableHeader",
        }));
        return [new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE } }), new Paragraph("")];
      }
      case "figure": {
        figN++;
        const out: Paragraph[] = [];
        const img = images.get(String(n.attrs?.path));
        if (img) {
          const w = Number(n.attrs?.width ?? 600), h = Number(n.attrs?.height ?? 400);
          const scale = Math.min(1, MAX_IMG_WIDTH / w);
          out.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [new ImageRun({ type: img.type, data: img.data, transformation: { width: Math.round(w * scale), height: Math.round(h * scale) }, altText: { name: "Figure", description: String(n.attrs?.alt ?? "") || `Figure ${figN}`, title: `Figure ${figN}` } })] }));
        } else out.push(new Paragraph({ children: [new TextRun({ text: "[image not available]", font: FONT, italics: true })] }));
        // With a list of figures, the number is a field, which Word's list of figures picks up.
        const label = layout.lof
          ? [new TextRun({ text: "Figure ", bold: true, font: FONT, size: 22 }), new SequentialIdentifier("Figure"), new TextRun({ text: ". ", bold: true, font: FONT, size: 22 })]
          : [new TextRun({ text: `Figure ${figN}. `, bold: true, font: FONT, size: 22 })];
        out.push(new Paragraph({ children: [...label, new TextRun({ text: String(n.attrs?.caption ?? ""), font: FONT, size: 22 })] }));
        return out;
      }
      default: return [];
    }
  };

  const centred = (text: string, size: number, opts2: { bold?: boolean; before?: number } = {}) =>
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: opts2.before ?? 0, after: 200 }, children: [new TextRun({ text, font: FONT, size, bold: opts2.bold })] });
  const front: (Block | TableOfContents)[] = [];
  const tp = layout.titlePage;
  if (tp) {
    // A title page of the researcher's own wording, then a new page.
    front.push(centred(opts.title, 36, { bold: true, before: 2400 }));
    titlePageAuthors(tp).forEach((a, i) => {
      front.push(centred(a.name, i === 0 ? SIZE + 4 : SIZE + 2, { bold: true, before: i === 0 ? 600 : 240 }));
      if (a.affiliation) front.push(centred(a.affiliation, SIZE, { before: 0 }));
      if (a.orcid) front.push(centred(`ORCID iD: ${orcidUrl(a.orcid)}`, SIZE, { before: 0 }));
      if (i === 0 && tp.registration) front.push(centred(`Reg. No: ${tp.registration}`, SIZE, { before: 0 }));
    });
    if (tp.statement) front.push(centred(tp.statement, SIZE, { before: 1200 }));
    titleLines(tp.supervisors).forEach((l, i) => front.push(centred(l, SIZE, { bold: i === 0 && /^supervisors?:?$/i.test(l), before: i === 0 ? 600 : 0 })));
    titleLines(tp.institution).forEach((l, i) => front.push(centred(l, SIZE, { bold: true, before: i === 0 ? 1200 : 0 })));
    if (tp.date) front.push(centred(tp.date, SIZE, { before: 200 }));
    front.push(new Paragraph({ children: [new PageBreak()] }));
  } else {
    front.push(new Paragraph({ heading: HeadingLevel.TITLE, alignment: AlignmentType.CENTER, children: [new TextRun({ text: opts.title, font: FONT, bold: true, size: 40 })] }));
  }
  // The table of contents and the lists of tables and figures, each on its own page. They go after any declaration and approval
  // pages at the start (contentsIndex), as a thesis or proposal sets them out.
  const contents: (Block | TableOfContents)[] = [];
  const contentsPage = (title: string, toc: TableOfContents) => {
    contents.push(new Paragraph({ children: [new TextRun({ text: title, font: FONT, bold: true, size: 32 })], spacing: { after: 200 } }), toc, new Paragraph({ children: [new PageBreak()] }));
  };
  if (layout.toc) contentsPage("Table of contents", new TableOfContents("Table of contents", { hyperlink: true, headingStyleRange: "1-3" }));
  if (layout.lot) contentsPage("List of tables", new TableOfContents("List of tables", { hyperlink: true, captionLabelIncludingNumbers: "Table" }));
  if (layout.lof) contentsPage("List of figures", new TableOfContents("List of figures", { hyperlink: true, captionLabelIncludingNumbers: "Figure" }));
  const contentsAt = contents.length ? contentsIndex(doc) : 0;
  const entries = fmt?.bibliographyHtml ?? [];
  // Hanging indent, as most reference styles use. Numbered styles keep their number as part of the entry text.
  const refList = () => entries.map((html) => new Paragraph({ children: htmlToRuns(bibEntryHtml(html), {}, FONT), indent: { left: 540, hanging: 540 }, spacing: { after: 120 } }));
  // With a References heading of its own (a protocol with appendices after it), the list goes under that heading; otherwise at the end.
  const at = referencesHeadingIndex(doc);
  const children: (Block | TableOfContents)[] = [...front];
  doc.content.forEach((b, i) => {
    if (i === contentsAt) children.push(...(i > 0 ? [new Paragraph({ children: [new PageBreak()] })] : []), ...contents);
    children.push(...block(b));
    if (i === at) children.push(...refList());
  });
  if (contents.length && contentsAt >= doc.content.length) children.push(...contents);
  if (at < 0 && entries.length) {
    children.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun({ text: opts.bibliographyHeading ?? "References", font: FONT })] }));
    children.push(...refList());
  }

  const numbering = {
    config: orderedRefs.map((reference) => ({
      reference,
      levels: Array.from({ length: 6 }, (_, level) => ({ level, format: LevelFormat.DECIMAL, text: `%${level + 1}.`, start: orderedStarts.get(reference)?.level === level ? orderedStarts.get(reference)!.start : 1, alignment: AlignmentType.START, style: { paragraph: { indent: { left: 720 + level * 360, hanging: 360 } } } })),
    })),
  };

  return new Document({
    creator: opts.author ?? "ToProt",
    title: opts.title,
    numbering,
    footnotes,
    // A table of contents is a field: Word fills it in when it asks to update fields on opening.
    ...(layout.toc || layout.lot || layout.lof ? { features: { updateFields: true } } : {}),
    styles: {
      default: { document: { run: { font: FONT, size: SIZE }, paragraph: { spacing: { line: Math.round(240 * layout.lineSpacing), lineRule: LineRuleType.AUTO, after: 120 } } } },
      paragraphStyles: [
        { id: "Heading1", name: "Heading 1", basedOn: "Normal", next: "Normal", quickFormat: true, run: { font: FONT, size: 32, bold: true }, paragraph: { spacing: { before: 320, after: 120 }, keepNext: true } },
        { id: "Heading2", name: "Heading 2", basedOn: "Normal", next: "Normal", quickFormat: true, run: { font: FONT, size: 27, bold: true }, paragraph: { spacing: { before: 240, after: 100 }, keepNext: true } },
        { id: "Heading3", name: "Heading 3", basedOn: "Normal", next: "Normal", quickFormat: true, run: { font: FONT, size: 24, bold: true }, paragraph: { spacing: { before: 200, after: 80 }, keepNext: true } },
        { id: "Heading4", name: "Heading 4", basedOn: "Normal", next: "Normal", quickFormat: true, run: { font: FONT, size: 24, bold: true, italics: true }, paragraph: { spacing: { before: 160, after: 60 }, keepNext: true } },
      ],
    },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838 }, margin: MARGINS[layout.margins] } },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 20 })] })] }) },
      children,
    }],
  });
}
