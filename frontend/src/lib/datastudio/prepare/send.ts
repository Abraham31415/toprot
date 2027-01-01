// What "Prepare with AI" sends. Only the shape of the data: column names, labels, types, ranges and counts, with a few lines from the
// protocol. No row is ever sent, and ID columns, names, dates of birth, phone numbers, addresses and free text are left out whole,
// their names too. The answers of a category go only when the person agreed to send that column's. Pure, so a test can hold it to this.

import type { ProtocolVar } from "../protocol-vars";
import type { Dataset } from "../types";
import { describeColumns, rowUnit, words, type ColumnInfo } from "./columns";
import { columnsNamed, type TaskId } from "./tasks";

/** At most this many columns are described, the most relevant first. */
export const MAX_COLUMNS = 160;
const MAX_COLUMN_CHARS = 13_000, MAX_ANSWER_CHARS = 5_000, MAX_PROTOCOL_CHARS = 3_000;
export const MAX_REQUEST = 800;
/** Columns whose answers can be sent with one request. */
export const MAX_ANSWER_COLUMNS = 3;

export const oneLine = (s: unknown, max: number) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export type Sendable = { request: string; task: TaskId | null; /** Columns whose answers the person agreed to send. */ answersOf: string[]; /** Questions already asked, with what the person chose. */ replies: { question: string; answer: string }[] };
export type ProtocolContext = { design?: string | null; question?: string | null; vars?: ProtocolVar[] };
export type Sent = { text: string; /** Columns described, and how many were not: private, or beyond the limit. */ columns: string[]; private: number; more: number };

const TASK_KINDS: Partial<Record<TaskId, ColumnInfo["kind"][]>> = { any: ["yesno"], count: ["yesno"], group: ["category"] };

/** One column as a line of text. Never a value from a row: a range and counts for numbers, how many different answers for a category. */
function line(c: ColumnInfo): string {
  const label = c.variable.label && c.variable.label !== c.name ? ` | ${oneLine(c.variable.label, 120)}` : "";
  const filled = `${c.filled} filled, ${c.blank} blank`;
  const what = c.kind === "yesno" ? `yes/no, ${c.answers.filter((a) => c.yesNo!.yes.includes(a.value)).reduce((s, a) => s + a.count, 0)} yes`
    : c.kind === "number" ? `number, ${c.min} to ${c.max}`
    : c.kind === "category" ? `${c.variable.measure === "ordinal" ? "ordered category" : "category"}, ${c.distinct} different answers`
    : c.kind === "date" ? "date" : c.kind === "acuity" ? "visual acuity written as text" : c.kind === "two_codes" ? "coded 1 and 2, meaning not stated" : "empty";
  return `- ${c.name}${label} | ${what} | ${filled}`;
}

/** Whether a column's answers may be offered for sending at all. */
export const canSendAnswers = (c: ColumnInfo | undefined): c is ColumnInfo => !!c && (c.kind === "category" || c.kind === "yesno") && c.answers.length > 0;

/** Exactly the lines sent for one column's answers, which the person sees before agreeing. */
export function answerLines(c: ColumnInfo): string[] {
  return c.answers.map((a) => `  "${oneLine(a.value, 80)}"${a.label ? ` = ${oneLine(a.label, 80)}` : ""} (${a.count})`);
}

export function protocolLines(p: ProtocolContext): string {
  const out: string[] = [];
  if (p.design) out.push(`Study design: ${oneLine(p.design, 200)}`);
  if (p.question) out.push(`Research question: ${oneLine(p.question, 400)}`);
  const order = ["outcome", "exposure", "covariate", "other"];
  const vars = (p.vars ?? []).filter((v) => order.includes(v.role)).sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role));
  for (const v of vars) {
    const l = `- ${oneLine(v.name, 100)} (${v.role}, ${v.type}${v.unit ? `, ${oneLine(v.unit, 30)}` : ""})${v.description ? `: ${oneLine(v.description, 300)}` : ""}`;
    if (out.join("\n").length + l.length > MAX_PROTOCOL_CHARS) break;
    out.push(l);
  }
  return out.join("\n");
}

/** Everything about the data and the study that goes to the AI, as the text it receives. */
export function whatIsSent(d: Dataset, q: Sendable, protocol: ProtocolContext = {}): Sent {
  const all = describeColumns(d), open = all.filter((c) => c.kind !== "private");
  const agreed = new Set(q.answersOf);
  const named = new Set(columnsNamed(q.request, d)), kinds = q.task ? TASK_KINDS[q.task] : undefined;
  const asked = new Set(words(q.request).filter((w) => w.length > 3));
  const score = (c: ColumnInfo) => (agreed.has(c.name) ? 100 : 0) + (named.has(c.name) ? 50 : 0) + (kinds?.includes(c.kind) ? 20 : 0) + words(`${c.name} ${c.label}`).filter((w) => asked.has(w)).length * 5 - (c.kind === "empty" ? 10 : 0);
  // The tasks that combine yes/no columns need no others, so no others go, except ones the request names.
  const fits = open.filter((c) => !kinds || kinds.includes(c.kind) || named.has(c.name) || agreed.has(c.name));
  const ranked = fits.map((c) => ({ c, s: score(c) })).sort((a, b) => b.s - a.s || a.c.index - b.c.index).map((x) => x.c);
  const chosen: ColumnInfo[] = [];
  let used = 0;
  for (const c of ranked) {
    const l = line(c).length + 1;
    if (chosen.length >= MAX_COLUMNS || used + l > MAX_COLUMN_CHARS) break;
    used += l; chosen.push(c);
  }
  chosen.sort((a, b) => a.index - b.index);
  const unit = rowUnit(d);
  const parts = [
    `COLUMNS (${chosen.length} of ${d.variables.length}; each row is ${unit.one === "row" ? "one row" : `one ${unit.one}`}):\n${chosen.map(line).join("\n")}`,
  ];
  let room = MAX_ANSWER_CHARS;
  for (const name of q.answersOf.slice(0, MAX_ANSWER_COLUMNS)) {
    const c = open.find((x) => x.name === name);
    if (!canSendAnswers(c)) continue;
    const text = answerLines(c).join("\n");
    if (text.length > room) continue;
    room -= text.length;
    parts.push(`ANSWERS IN ${c.name} (with how many rows have each):\n${text}`);
  }
  const p = protocolLines(protocol);
  if (p) parts.push(`FROM THE PROTOCOL:\n${p}`);
  return { text: parts.join("\n\n"), columns: chosen.map((c) => c.name), private: all.length - open.length, more: fits.length - chosen.length };
}
