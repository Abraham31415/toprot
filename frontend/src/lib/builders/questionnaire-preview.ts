import { DONT_KNOW, OTHER, REFUSED, isNumeric, type Question } from "./questionnaire";

// "Preview as respondent": which question comes next given the answers so far, and whether an answer would be accepted.
// Answers are stored codes (a list of codes for "choose all that apply"), the same values KoBoToolbox or ODK would store.
// Nothing here is saved anywhere.

export type Answers = Record<string, string | string[] | undefined>;

/** Is the question asked? Only if its condition's question was itself asked and has the chosen answer. */
export function isAsked(q: Question, answers: Answers, byId: Map<string, Question>, depth = 0): boolean {
  if (!q.showIf) return true;
  const src = byId.get(q.showIf.id);
  if (!src || depth > 200 || !isAsked(src, answers, byId, depth + 1)) return false;
  const code = src.choices.find(([, l]) => l === q.showIf!.value)?.[0];
  const a = answers[src.id];
  return Array.isArray(a) ? !!code && a.includes(code) : a === code;
}

/** Index of the next asked question after `from` (use -1 for the first), or -1 at the end. */
export function nextAsked(qs: Question[], answers: Answers, from: number): number {
  const byId = new Map(qs.map((q) => [q.id, q]));
  for (let i = from + 1; i < qs.length; i++) if (isAsked(qs[i], answers, byId)) return i;
  return -1;
}

/** Why an answer would be refused, or null. `other` is the text typed for "Other, please specify". */
export function answerProblem(q: Question, answer: string | string[] | undefined, other = ""): string | null {
  if (q.type === "note" || q.type === "gps") return null;
  const empty = answer === undefined || (Array.isArray(answer) ? answer.length === 0 : answer.trim() === "");
  if (empty) return q.required ? "This question needs an answer." : null;
  if (Array.isArray(answer)) {
    for (const [code, label] of [DONT_KNOW, REFUSED]) if (answer.includes(code) && answer.length > 1) return `"${label}" cannot be chosen with other answers.`;
  }
  const chose = (code: string) => (Array.isArray(answer) ? answer.includes(code) : answer === code);
  if (q.other && chose(OTHER[0]) && q.required && !other.trim()) return "Please specify the other answer.";
  if (isNumeric(q.type) && typeof answer === "string") {
    const t = answer.trim();
    if (!/^-?\d+(\.\d+)?$/.test(t)) return q.type === "integer" ? "Enter a whole number." : "Enter a number.";
    const v = Number(t);
    if (q.type === "integer" && !Number.isInteger(v)) return "Enter a whole number.";
    if ((q.min !== null && v < q.min) || (q.max !== null && v > q.max)) {
      return q.min !== null && q.max !== null ? `Enter a value from ${q.min} to ${q.max}.` : q.min !== null ? `Enter a value of at least ${q.min}.` : `Enter a value of at most ${q.max}.`;
    }
  }
  return null;
}
