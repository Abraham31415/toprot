// What "Prepare with AI" sends. Only the shape of the data: column names, labels, types, ranges and counts, with a few lines from the
// protocol. No row is ever sent, and ID columns, names, dates of birth, phone numbers, addresses and free text are left out whole,
// their names too. The answers of a category go only when the person agreed to send that column's. Pure, so a test can hold it to this.

import type { Definition } from "@/lib/protocol/front-matter";
import type { ProtocolVar } from "../protocol-vars";
import type { Dataset } from "../types";
import { describeColumns, rowUnit, words, type ColumnInfo } from "./columns";
import { eyePairs } from "./eyes";
import { columnsNamed, type TaskId } from "./tasks";

/** Columns and answers share this room, so a request stays under the feature's max_input_chars. Answers come first: the person agreed to them. */
const MAX_DATA_CHARS = 17_500, MAX_COLUMN_CHARS = 13_000, MAX_ANSWER_CHARS = 11_000, MAX_PROTOCOL_CHARS = 3_000, MAX_DEFINITION_CHARS = 2_000;
export const MAX_REQUEST = 800;
/** Columns whose answers can be sent with one request: both eyes of a full examination. */
export const MAX_ANSWER_COLUMNS = 60;

export const oneLine = (s: unknown, max: number) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export type Sendable = { request: string; task: TaskId | null; /** Columns whose answers the person agreed to send. */ answersOf: string[]; /** Questions already asked, with what the person chose. */ replies: { question: string; answer: string }[] };
export type ProtocolContext = { design?: string | null; question?: string | null; vars?: ProtocolVar[]; /** The protocol's operational definitions (front matter). */ definitions?: Definition[] };
export type Sent = { text: string; /** Columns described, and how many were not: private, or beyond the limit. */ columns: string[]; /** Sent by name only, when a wide dataset does not fit. */ names: string[]; private: number; more: number };

const TASK_KINDS: Partial<Record<TaskId, ColumnInfo["kind"][]>> = { any: ["yesno", "category"], count: ["yesno", "category"], group: ["category"], definitions: ["number", "category", "yesno"] };

/** One column as a line of text. Never a value from a row: a range and counts for numbers, how many different answers for a category. */
export function columnLine(c: ColumnInfo, short = false): string {
  const label = c.variable.label && c.variable.label !== c.name ? ` | ${oneLine(c.variable.label, short ? 50 : 120)}` : "";
  const filled = short ? `${c.blank} blank` : `${c.filled} filled, ${c.blank} blank`;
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

/** The answers of the columns agreed to, as they are sent, and the columns that did not fit. */
export function answersText(d: Dataset, names: string[]): { text: string; columns: string[]; left: string[] } {
  const info = new Map(describeColumns(d).map((c) => [c.name, c])), columns: string[] = [], left: string[] = [], out: string[] = [];
  let used = 0;
  for (const name of new Set(names)) {
    const c = info.get(name);
    if (!canSendAnswers(c)) continue;
    const text = `${name}\n${answerLines(c).join("\n")}`;
    if (columns.length >= MAX_ANSWER_COLUMNS || used + text.length + 1 > MAX_ANSWER_CHARS) { left.push(name); continue; }
    used += text.length + 1; columns.push(name); out.push(text);
  }
  return { text: out.join("\n"), columns, left };
}

const EYES = new Set(["eye", "eyes", "ocular", "ophthalmic", "right", "left", "either", "both"]);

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
  // Operational definitions have their own room, so a long list of variables never pushes them out.
  const defs: string[] = [];
  for (const d of p.definitions ?? []) {
    if (!d.term.trim() || !d.definition.trim()) continue;
    const l = `- ${oneLine(d.term, 100)}: ${oneLine(d.definition, 400)}`;
    if (defs.join("\n").length + l.length > MAX_DEFINITION_CHARS) break;
    defs.push(l);
  }
  if (defs.length) out.push(`Operational definitions:\n${defs.join("\n")}`);
  return out.join("\n");
}

/** Everything about the data and the study that goes to the AI, as the text it receives. */
export function whatIsSent(d: Dataset, q: Sendable, protocol: ProtocolContext = {}): Sent {
  const all = describeColumns(d), open = all.filter((c) => c.kind !== "private");
  const agreed = new Set(q.answersOf), answers = answersText(d, q.answersOf);
  const named = new Set(columnsNamed(q.request, d)), kinds = q.task ? TASK_KINDS[q.task] : undefined;
  const asked = new Set(words(q.request).filter((w) => w.length > 3));
  const score = (c: ColumnInfo) => (agreed.has(c.name) ? 100 : 0) + (named.has(c.name) ? 50 : 0) + (kinds?.includes(c.kind) ? 20 : 0) + words(`${c.name} ${c.label}`).filter((w) => asked.has(w)).length * 5 - (c.kind === "empty" ? 10 : 0);
  // The tasks that combine yes/no answers need no numbers or dates, so none go, except ones the request names.
  const fits = open.filter((c) => !kinds || kinds.includes(c.kind) || named.has(c.name) || agreed.has(c.name));
  const scores = new Map(fits.map((c) => [c.name, score(c)]));
  // The right and the left eye stay together: whatever speaks for one speaks for the other. A request about eyes puts them first.
  const aboutEyes = words(q.request).some((w) => EYES.has(w));
  for (const { right, left } of eyePairs(d)) if (scores.has(right) && scores.has(left)) {
    const s = Math.max(scores.get(right)!, scores.get(left)!) + (aboutEyes ? 15 : 0);
    scores.set(right, s); scores.set(left, s);
  }
  const ranked = [...fits].sort((a, b) => scores.get(b.name)! - scores.get(a.name)! || a.index - b.index);
  // Every column in full when there is room, then every column in short, then the most relevant in short and the others by name.
  const room = Math.min(MAX_COLUMN_CHARS, MAX_DATA_CHARS - answers.text.length), size = (short: boolean) => fits.reduce((s, c) => s + columnLine(c, short).length + 1, 0);
  const short = size(false) > room, limit = short && size(true) > room ? room * 0.7 : room;
  const chosen: ColumnInfo[] = [], names: ColumnInfo[] = [];
  let used = 0;
  for (const c of ranked) {
    const l = columnLine(c, short).length + 1;
    if (!names.length && used + l <= limit) { used += l; chosen.push(c); } else if (used + c.name.length + 2 <= room) { used += c.name.length + 2; names.push(c); } else break;
  }
  const inOrder = (a: ColumnInfo, b: ColumnInfo) => a.index - b.index;
  chosen.sort(inOrder); names.sort(inOrder);
  const unit = rowUnit(d);
  const parts = [
    `COLUMNS (${chosen.length} of ${d.variables.length}; each row is ${unit.one === "row" ? "one row" : `one ${unit.one}`}):\n${chosen.map((c) => columnLine(c, short)).join("\n")}`,
  ];
  if (names.length) parts.push(`MORE COLUMNS (names only):\n${names.map((c) => c.name).join(", ")}`);
  if (answers.columns.length) parts.push(`ANSWERS (with how many rows have each):\n${answers.text}`);
  const p = protocolLines(protocol);
  if (p) parts.push(`FROM THE PROTOCOL:\n${p}`);
  return { text: parts.join("\n\n"), columns: chosen.map((c) => c.name), names: names.map((c) => c.name), private: all.length - open.length, more: fits.length - chosen.length - names.length };
}
