import { Packer } from "docx";
import { MAX_QUESTION_ROWS, OTHER, QROW_KEYS, buildQuestionnaire, codebookCsv, definitionInputs, definitionVersion, isNumeric, languageLabel, rangeText, xlsform, type QRow } from "../builders/questionnaire";
import { buildQuestionnaireDocx, goTos } from "../builders/questionnaire-docx";
import { parseRows } from "../tools/builders-design";
import { buildXlsx } from "../xlsx/write";
import { safeSegment, type PackageEntry } from "./build";

// Saved questionnaires in the publication package (Word form, XLSForm and codebook for the latest version of each) and in the
// ethics package (an appendix the document service prints). Pure apart from packing the Word file, so it is tested directly.

export type QuestionnaireVersionRow = { questionnaire_id: string; title: string; version_number: number; definition: unknown; created_at: string };

/** The latest version of each questionnaire, newest first. */
export function latestVersions(rows: QuestionnaireVersionRow[]): QuestionnaireVersionRow[] {
  const best = new Map<string, QuestionnaireVersionRow>();
  for (const r of rows) {
    const b = best.get(r.questionnaire_id);
    if (!b || r.version_number > b.version_number) best.set(r.questionnaire_id, r);
  }
  return [...best.values()].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

function build(row: QuestionnaireVersionRow) {
  const inputs = definitionInputs(row.definition);
  const rows = parseRows<QRow>(inputs.rows, QROW_KEYS, MAX_QUESTION_ROWS);
  if (typeof rows === "string") return null;
  const r = buildQuestionnaire(rows, definitionVersion(row.definition));
  return r.ok ? { questions: r.questions, title: inputs.title || row.title, language: languageLabel(inputs.lang2) } : null;
}

export async function collectQuestionnaires(rows: QuestionnaireVersionRow[]): Promise<{ entries: PackageEntry[]; notes: string[] }> {
  const entries: PackageEntry[] = [];
  const notes: string[] = [];
  for (const row of latestVersions(rows)) {
    const b = build(row);
    if (!b) { notes.push(`Questionnaire "${row.title}" (version ${row.version_number}) could not be read and was left out.`); continue; }
    const base = `questionnaires/${safeSegment(b.title, "questionnaire", 60)}_v${row.version_number}`;
    const doc = await Packer.toBuffer(buildQuestionnaireDocx(b.questions, { title: b.title, language: b.language }));
    const form = xlsform(b.questions, b.title, b.language);
    entries.push(
      { path: `${base}.docx`, data: new Uint8Array(doc), description: `Questionnaire "${b.title}", version ${row.version_number} (Word, for printing)` },
      { path: `${base}_xlsform.xlsx`, data: buildXlsx([{ name: "survey", rows: form.survey }, { name: "choices", rows: form.choices }, { name: "settings", rows: form.settings }]), description: `Questionnaire "${b.title}", version ${row.version_number} (XLSForm for KoBoToolbox or ODK)` },
      { path: `${base}_codebook.csv`, data: codebookCsv(b.questions), description: `Codebook for questionnaire "${b.title}", version ${row.version_number}` },
    );
  }
  return { entries, notes };
}

/** One printed line of the ethics appendix. text2 is the second language, when there is one. */
export type AppendixItem = { kind: "section" | "question" | "instruction" | "option" | "answer" | "note"; text: string; text2?: string };
export type QuestionnaireAppendix = { title: string; version: number; language: string; items: AppendixItem[] };

/** The latest version of each questionnaire as plain lines for the document service's ethics package. */
export function questionnaireAppendices(rows: QuestionnaireVersionRow[], max = 5): QuestionnaireAppendix[] {
  const out: QuestionnaireAppendix[] = [];
  for (const row of latestVersions(rows).slice(0, max)) {
    const b = build(row);
    if (!b) continue;
    const byId = new Map(b.questions.map((q) => [q.id, q]));
    const jumps = goTos(b.questions);
    const items: AppendixItem[] = [];
    const t2 = (s: string) => (b.language && s ? { text2: s } : {});
    let section = "";
    for (const q of b.questions) {
      if (q.section && q.section !== section) { section = q.section; items.push({ kind: "section", text: section }); }
      if (q.type === "note") { items.push({ kind: "note", text: q.text, ...t2(q.text2) }); continue; }
      items.push({ kind: "question", text: `${q.n}. ${q.text}${q.required ? "" : " (optional)"}`, ...t2(q.text2 ? `${q.n}. ${q.text2}` : "") });
      if (q.showIf) {
        const src = byId.get(q.showIf.id)!;
        items.push({ kind: "instruction", text: src.type === "multi" ? `Ask only if "${q.showIf.value}" was chosen in Q${src.n}.` : `Ask only if Q${src.n} is "${q.showIf.value}".` });
      }
      if (q.type === "multi") items.push({ kind: "instruction", text: "Tick all that apply." });
      q.choices.forEach(([code, label], k) => {
        const jump = jumps.get(q.id)?.get(code);
        items.push({ kind: "option", text: `${label} (${code})${code === OTHER[0] ? ": ____________" : ""}${jump ? `  → Go to ${jump}` : ""}`, ...t2(q.labels2[k]) });
      });
      const range = rangeText(q);
      if (isNumeric(q.type)) items.push({ kind: "answer", text: `__________ ${q.unit}${range ? ` (${range})` : ""}`.trim() });
      else if (q.type === "date") items.push({ kind: "answer", text: "__ __ / __ __ / __ __ __ __" });
      else if (q.type === "time") items.push({ kind: "answer", text: "__ __ : __ __" });
      else if (q.type === "gps") items.push({ kind: "answer", text: "Latitude __________  Longitude __________" });
      else if (q.type === "text") items.push({ kind: "answer", text: "______________________________" });
    }
    out.push({ title: b.title, version: row.version_number, language: b.language, items });
  }
  return out;
}
