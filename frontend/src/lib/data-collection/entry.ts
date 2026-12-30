import { OTHER, buildQuestionnaire, definitionVersion, type QRow, type Question } from "@/lib/builders/questionnaire";
import { answerProblem, isAsked, type Answers } from "@/lib/builders/questionnaire-preview";

// Web data entry (reorganisation plan, PR 20). Answers are kept by question id while entering, exactly like the builder's preview, and
// stored by variable name, the columns the codebook and the XLSForm use: a "choose all that apply" question becomes one 0/1 column per
// option, "Other" its own _other column. Questions that were skipped are left out. The server checks every answer again against the
// questionnaire version the form was published with.

/** The questions of a saved questionnaire version, from its stored definition. */
export function questionsOf(definition: unknown): Question[] | null {
  const rows = (definition && typeof definition === "object" ? (definition as { rows?: unknown }).rows : null);
  if (!Array.isArray(rows)) return null;
  const built = buildQuestionnaire(rows as QRow[], definitionVersion(definition));
  return built.ok ? built.questions : null;
}

export type EntryProblem = { questionId: string; n: number; message: string };

/** Every answer that would be refused, among the questions asked. */
export function entryProblems(qs: Question[], answers: Answers, others: Record<string, string>): EntryProblem[] {
  const byId = new Map(qs.map((q) => [q.id, q]));
  const out: EntryProblem[] = [];
  for (const q of qs) {
    if (!isAsked(q, answers, byId)) continue;
    const p = answerProblem(q, answers[q.id], others[q.id] ?? "");
    if (p) out.push({ questionId: q.id, n: q.n, message: p });
  }
  return out;
}

/** The first answer that would be refused, among the questions asked. */
export function entryProblem(qs: Question[], answers: Answers, others: Record<string, string>): EntryProblem | null {
  return entryProblems(qs, answers, others)[0] ?? null;
}

/** The checks on a stored record (response management's Check): each problem as "Question n: message". */
export function recordProblems(qs: Question[], record: Record<string, unknown>): string[] {
  const { answers, others } = fromRecord(qs, record);
  return entryProblems(qs, answers, others).map((p) => `${p.n ? `Question ${p.n}: ` : ""}${p.message}`);
}

const MAX_TEXT = 2000;

/** The record to store: values by variable name, only for questions asked, each a string. */
export function toRecord(qs: Question[], answers: Answers, others: Record<string, string>): Record<string, string> {
  const byId = new Map(qs.map((q) => [q.id, q]));
  const out: Record<string, string> = {};
  for (const q of qs) {
    if (q.type === "note" || q.type === "gps" || !isAsked(q, answers, byId)) continue;
    const a = answers[q.id];
    if (q.type === "multi") {
      const picked = Array.isArray(a) ? a : [];
      if (!picked.length) continue;
      for (const [code] of q.choices) out[`${q.variable}_${code}`] = picked.includes(code) ? "1" : "0";
      if (q.other && picked.includes(OTHER[0]) && others[q.id]?.trim()) out[`${q.variable}_other`] = others[q.id].trim().slice(0, MAX_TEXT);
      continue;
    }
    const v = typeof a === "string" ? a.trim() : "";
    if (!v) continue;
    if (q.choices.length && !q.choices.some(([c]) => c === v)) continue;
    out[q.variable] = v.slice(0, MAX_TEXT);
    if (q.other && v === OTHER[0] && others[q.id]?.trim()) out[`${q.variable}_other`] = others[q.id].trim().slice(0, MAX_TEXT);
  }
  return out;
}

/** Answers back from a stored record, to edit it on the same screens. */
export function fromRecord(qs: Question[], record: Record<string, unknown>): { answers: Answers; others: Record<string, string> } {
  const answers: Answers = {}, others: Record<string, string> = {};
  const str = (k: string) => (typeof record[k] === "string" ? (record[k] as string) : record[k] == null ? "" : String(record[k]));
  for (const q of qs) {
    if (q.type === "note" || q.type === "gps") continue;
    if (q.type === "multi") {
      const picked = q.choices.map(([c]) => c).filter((c) => str(`${q.variable}_${c}`) === "1");
      if (picked.length) answers[q.id] = picked;
    } else if (str(q.variable)) answers[q.id] = str(q.variable);
    if (q.other && str(`${q.variable}_other`)) others[q.id] = str(`${q.variable}_other`);
  }
  return { answers, others };
}
