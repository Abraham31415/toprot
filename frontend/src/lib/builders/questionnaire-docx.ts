import { AlignmentType, BorderStyle, Document, Footer, Packer, PageNumber, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, WidthType } from "docx";
import { QROW_KEYS, MAX_QUESTION_ROWS, MAIN_LANGUAGE, OTHER, buildQuestionnaire, isNumeric, languageLabel, rangeText, type QRow, type Question } from "./questionnaire";
import { parseRows } from "../tools/builders-design";

// The questionnaire as a Word document for printing and for ethics submission: a box for the interviewer ID and date,
// sections, numbered questions, tick boxes with answer codes, "Go to" instructions from the skip logic, and, with a second
// language, the two languages side by side.

const FONT = "Calibri";
const BOX = "☐";
const run = (text: string, o: { bold?: boolean; italics?: boolean; size?: number; color?: string } = {}) => new TextRun({ text, font: FONT, size: o.size ?? 22, bold: o.bold, italics: o.italics, color: o.color });
const para = (children: TextRun[], o: { after?: number; before?: number; indent?: number; keepNext?: boolean; shade?: boolean } = {}) => new Paragraph({
  children, spacing: { after: o.after ?? 60, before: o.before ?? 0 }, indent: o.indent ? { left: o.indent } : undefined, keepNext: o.keepNext,
  shading: o.shade ? { type: ShadingType.CLEAR, fill: "EEF1F6", color: "auto" } : undefined,
});
const NONE = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const noBorders = { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE };

/**
 * Where each answer of a choose-one question sends the interviewer, when it skips anything: "Q7", a note, or "the end".
 * Conditions on other questions are assumed to be met, so only skips decided by this answer are written.
 */
export function goTos(qs: Question[]): Map<string, Map<string, string>> {
  const out = new Map<string, Map<string, string>>();
  const byId = new Map(qs.map((q) => [q.id, q]));
  qs.forEach((src, i) => {
    if (src.type === "multi" || !src.choices.length) return;
    const asked = (q: Question, code: string, depth = 0): boolean => {
      if (!q.showIf || depth > 200) return true;
      const from = byId.get(q.showIf.id);
      if (!from) return true;
      if (from.id === src.id) return from.choices.find(([, l]) => l === q.showIf!.value)?.[0] === code;
      return asked(from, code, depth + 1);
    };
    for (const [code] of src.choices) {
      let j = i + 1;
      while (j < qs.length && !asked(qs[j], code)) j++;
      if (j === i + 1) continue;
      const t = qs[j];
      const target = !t ? "the end" : t.n ? `Q${t.n}` : `the note before Q${qs.slice(j).find((q) => q.n)?.n ?? "the end"}`;
      if (!out.has(src.id)) out.set(src.id, new Map());
      out.get(src.id)!.set(code, target);
    }
  });
  return out;
}

/** The answer area of a question, as lines of text (tick boxes are added for choices). */
function answerLines(q: Question): string[] {
  const range = rangeText(q);
  if (isNumeric(q.type)) return [`__________ ${q.unit}${range ? `  (${range})` : ""}`.trimEnd()];
  if (q.type === "date") return ["__ __ / __ __ / __ __ __ __  (day / month / year)"];
  if (q.type === "time") return ["__ __ : __ __  (24-hour clock)"];
  if (q.type === "gps") return ["Latitude ______________   Longitude ______________  (decimal degrees)"];
  if (q.type === "text") return ["______________________________________________________", "______________________________________________________"];
  return [];
}

type Item = { en: TextRun[]; other: TextRun[]; indent?: number; shade?: boolean; keepNext?: boolean };

function items(q: Question, byId: Map<string, Question>, jumps: Map<string, string> | undefined, second: boolean): Item[] {
  const out: Item[] = [];
  const t2 = (s: string) => (second ? [run(s)] : []);
  if (q.type === "note") {
    out.push({ en: [run(q.text, { italics: true })], other: second ? [run(q.text2, { italics: true })] : [], shade: true });
    return out;
  }
  out.push({ en: [run(`${q.n}. `, { bold: true }), run(q.text, { bold: true }), ...(q.required ? [] : [run(" (optional)", { italics: true, color: "666666" })])], other: second ? [run(q.text2, { bold: true })] : [], keepNext: true });
  if (q.showIf) {
    const src = byId.get(q.showIf.id)!;
    const cond = src.type === "multi" ? `Ask only if "${q.showIf.value}" was chosen in Q${src.n}.` : `Ask only if Q${src.n} is "${q.showIf.value}".`;
    out.push({ en: [run(cond, { italics: true, color: "555555", size: 20 })], other: [], indent: 360, keepNext: true });
  }
  if (q.type === "multi") out.push({ en: [run("Tick all that apply.", { italics: true, color: "555555", size: 20 })], other: [], indent: 360, keepNext: true });
  q.choices.forEach(([code, label], k) => {
    const jump = jumps?.get(code);
    const tail = [run(`  (${code})`, { color: "777777", size: 20 }), ...(code === OTHER[0] ? [run(": ____________________")] : []), ...(jump ? [run(`   → Go to ${jump}`, { bold: true, size: 20 })] : [])];
    out.push({ en: [run(`${BOX} `), run(label), ...tail], other: second ? [run(`${BOX} `), run(q.labels2[k] ?? "")] : [], indent: 360, keepNext: k < q.choices.length - 1 });
  });
  for (const line of answerLines(q)) out.push({ en: [run(line)], other: t2(""), indent: 360 });
  return out;
}

export function buildQuestionnaireDocx(qs: Question[], opts: { title: string; language?: string }): Document {
  const lang = languageLabel(opts.language);
  const second = !!lang;
  const byId = new Map(qs.map((q) => [q.id, q]));
  const jumps = goTos(qs);
  const title = opts.title.trim() || "Questionnaire";
  const body: (Paragraph | Table)[] = [
    para([run(title, { bold: true, size: 32 })], { after: 160 }),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        new TableRow({ children: [
          new TableCell({ children: [para([run("Interviewer ID: ", { bold: true }), run("________________")], { before: 80, after: 80 })] }),
          new TableCell({ children: [para([run("Date of interview: ", { bold: true }), run("__ __ / __ __ / __ __ __ __")], { before: 80, after: 80 })] }),
        ] }),
        new TableRow({ children: [
          new TableCell({ children: [para([run("Respondent ID: ", { bold: true }), run("________________")], { before: 80, after: 80 })] }),
          new TableCell({ children: [para([run("Time started: ", { bold: true }), run("__ __ : __ __")], { before: 80, after: 80 })] }),
        ] }),
      ],
    }),
    para([run(second ? `Languages: ${MAIN_LANGUAGE} and ${lang}. Answer codes are in brackets.` : "Answer codes are in brackets. Follow the “Go to” instructions.", { italics: true, size: 20, color: "555555" })], { before: 120, after: 200 }),
  ];
  let section = "";
  for (const q of qs) {
    if (q.section && q.section !== section) {
      section = q.section;
      body.push(para([run(section.toUpperCase(), { bold: true, size: 24 })], { before: 240, after: 120, keepNext: true }));
    }
    const its = items(q, byId, jumps.get(q.id), second);
    if (second) {
      body.push(new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: noBorders,
        rows: its.map((it) => new TableRow({ cantSplit: true, children: [
          new TableCell({ width: { size: 50, type: WidthType.PERCENTAGE }, children: [para(it.en, { indent: it.indent, shade: it.shade, keepNext: it.keepNext })] }),
          new TableCell({ width: { size: 50, type: WidthType.PERCENTAGE }, children: [para(it.other, { indent: it.indent, shade: it.shade, keepNext: it.keepNext })] }),
        ] })),
      }));
      body.push(para([], { after: 80 }));
    } else {
      its.forEach((it, k) => body.push(para(it.en, { indent: it.indent, shade: it.shade, keepNext: it.keepNext, before: k === 0 ? 120 : 0 })));
    }
  }
  body.push(para([run("End of the questionnaire. Thank the respondent.", { italics: true })], { before: 300 }));
  return new Document({
    creator: "ToProt",
    title,
    sections: [{
      properties: { page: { margin: { top: 1000, bottom: 1000, left: 1100, right: 1100 } } },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [run(`${title}  ·  page `, { size: 18, color: "777777" }), new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 18, color: "777777" })] })] }) },
      children: body,
    }],
  });
}

/** The tool's inputs (title, second language, question rows) as a Word document, or the build error. */
export function questionnaireDocxFromInputs(raw: Record<string, string>): { ok: true; doc: Document; filename: string } | { ok: false; error: string } {
  const rows = parseRows<QRow>(raw.rows, QROW_KEYS, MAX_QUESTION_ROWS);
  if (typeof rows === "string") return { ok: false, error: rows };
  const r = buildQuestionnaire(rows);
  if (!r.ok) return r;
  const title = (raw.title ?? "").trim() || "Questionnaire";
  return { ok: true, doc: buildQuestionnaireDocx(r.questions, { title, language: raw.lang2 }), filename: `${title.replace(/[^\p{L}\p{N} _-]/gu, "").trim().replace(/\s+/g, "_").slice(0, 60) || "questionnaire"}.docx` };
}

export async function questionnaireDocxBlob(raw: Record<string, string>): Promise<{ blob: Blob; filename: string } | { error: string }> {
  const r = questionnaireDocxFromInputs(raw);
  if (!r.ok) return { error: r.error };
  return { blob: await Packer.toBlob(r.doc), filename: r.filename };
}
