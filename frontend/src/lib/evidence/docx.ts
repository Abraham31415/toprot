import { AlignmentType, Document, Packer, PageOrientation, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, WidthType } from "docx";
import { EVIDENCE_COLUMNS, type Column, type EvidenceRef, type EvidenceRowData } from "./model";

// The evidence table as a real Word document: A4 landscape, one row per study, headers repeated on every page.

const FONT = "Calibri";
const run = (text: string, opts: { bold?: boolean; size?: number } = {}) => new TextRun({ text, font: FONT, size: opts.size ?? 18, bold: opts.bold });

/** Cell text keeps the researcher's line breaks as separate paragraphs. */
const cellParas = (text: string, bold = false) => {
  const lines = text.split("\n");
  return lines.map((l) => new Paragraph({ children: [run(l, { bold })], spacing: { after: 40 } }));
};

const cell = (text: string, header = false) => new TableCell({
  children: cellParas(text, header),
  shading: header ? { type: ShadingType.CLEAR, fill: "E8E8E8", color: "auto" } : undefined,
  margins: { top: 40, bottom: 40, left: 70, right: 70 },
});

export function buildEvidenceDocx(rows: EvidenceRowData[], refs: Map<string, EvidenceRef>, title: string, columns: Column[] = [...EVIDENCE_COLUMNS]): Document {
  const head = ["Study", ...columns.map((c) => c.label)];
  const header = new TableRow({ tableHeader: true, children: head.map((h) => cell(h, true)) });
  const body = rows.map((r) => {
    const ref = refs.get(r.referenceId);
    const study = ref ? `${ref.label}\n${ref.title}${ref.journal ? `\n${ref.journal}${ref.year ? ` ${ref.year}` : ""}` : ""}` : "Reference removed";
    return new TableRow({ children: [cell(study), ...columns.map((c) => cell(r.cells[c.id] ?? ""))] });
  });
  return new Document({
    creator: "ToProt",
    title,
    sections: [{
      properties: { page: { size: { orientation: PageOrientation.LANDSCAPE, width: 11906, height: 16838 }, margin: { top: 1000, bottom: 1000, left: 900, right: 900 } } },
      children: [
        new Paragraph({ alignment: AlignmentType.LEFT, spacing: { after: 160 }, children: [run(title, { bold: true, size: 28 })] }),
        new Table({ rows: [header, ...body], width: { size: 100, type: WidthType.PERCENTAGE } }),
      ],
    }],
  });
}

export async function evidenceDocxBlob(rows: EvidenceRowData[], refs: Map<string, EvidenceRef>, title: string, columns: Column[] = [...EVIDENCE_COLUMNS]): Promise<Blob> {
  return Packer.toBlob(buildEvidenceDocx(rows, refs, title, columns));
}
