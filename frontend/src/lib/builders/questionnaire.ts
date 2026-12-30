import { safeCsvField } from "../csv-safe";
import { slugify, uniqueSlug } from "../protocol/slug";

// The Questionnaire Builder's rules: questions as written (rows) become numbered questions with variable names and answer
// codes, then a printable form, a codebook, protocol variables and an XLSForm for KoBoToolbox or ODK. Pure, so it runs in the
// browser, on the server (where tool results are recomputed before they touch a protocol) and in tests.

export type QType = "single" | "multi" | "yesno" | "integer" | "number" | "scale" | "date" | "time" | "text" | "gps" | "note";
export type ScaleKind = "agreement" | "frequency" | "satisfaction" | "importance";
export type ScalePoints = 3 | 4 | 5 | 7;

/**
 * One question as stored (every value is text so it travels as JSON in a tool input). Skip logic points at an earlier
 * question by its id (showIfId) and one of its answers (showIfValue), so moving questions never breaks it. Older drafts
 * wrote skip logic as "3 = Yes" in showIf; that is still read.
 */
export type QRow = {
  id?: string; section: string; text: string; type: string; options: string; required: string; unit: string;
  showIf?: string; showIfId?: string; showIfValue?: string; min?: string; max?: string;
  /** "yes" adds Don't know (88), Refused (99) or Other, please specify (96). */
  dk?: string; refused?: string; other?: string;
  /** Rating scales: the kind and the number of points. */
  scale?: string; points?: string;
  /** Second language: the question, and every answer label one per line in the order of choicesFor. */
  text2?: string; options2?: string;
};

/** The most rows (questions and notes) one questionnaire may have. */
export const MAX_QUESTION_ROWS = 300;

/** Every text column of a QRow, for reading rows from JSON. */
export const QROW_KEYS: (keyof QRow)[] = ["id", "section", "text", "type", "options", "required", "unit", "showIf", "showIfId", "showIfValue", "min", "max", "dk", "refused", "other", "scale", "points", "text2", "options2"];

type ProtocolType = "categorical" | "binary" | "continuous" | "text" | "date" | "ordinal";

export const QTYPES: { value: QType; label: string; varType: ProtocolType | null }[] = [
  { value: "single", label: "Choose one", varType: "categorical" },
  { value: "multi", label: "Choose all that apply", varType: "binary" },
  { value: "yesno", label: "Yes or no", varType: "binary" },
  { value: "integer", label: "Whole number", varType: "continuous" },
  { value: "number", label: "Number with decimals", varType: "continuous" },
  { value: "scale", label: "Rating scale", varType: "ordinal" },
  { value: "date", label: "Date", varType: "date" },
  { value: "time", label: "Time", varType: "text" },
  { value: "text", label: "Free text", varType: "text" },
  { value: "gps", label: "GPS location", varType: "continuous" },
  { value: "note", label: "Instruction or note (no answer)", varType: null },
];

const NEITHER_AGREE = "Neither agree nor disagree";
const NEITHER_SAT = "Neither satisfied nor dissatisfied";
/** Answer labels for each rating scale, lowest first; they are coded 1, 2, 3 ... in this order. */
export const SCALES: Record<ScaleKind, { label: string; points: Record<ScalePoints, string[]> }> = {
  agreement: { label: "Agreement", points: {
    3: ["Disagree", NEITHER_AGREE, "Agree"],
    4: ["Strongly disagree", "Disagree", "Agree", "Strongly agree"],
    5: ["Strongly disagree", "Disagree", NEITHER_AGREE, "Agree", "Strongly agree"],
    7: ["Strongly disagree", "Disagree", "Somewhat disagree", NEITHER_AGREE, "Somewhat agree", "Agree", "Strongly agree"],
  } },
  frequency: { label: "Frequency", points: {
    3: ["Never", "Sometimes", "Often"],
    4: ["Never", "Sometimes", "Often", "Always"],
    5: ["Never", "Rarely", "Sometimes", "Often", "Always"],
    7: ["Never", "Very rarely", "Rarely", "Sometimes", "Often", "Very often", "Always"],
  } },
  satisfaction: { label: "Satisfaction", points: {
    3: ["Dissatisfied", NEITHER_SAT, "Satisfied"],
    4: ["Very dissatisfied", "Dissatisfied", "Satisfied", "Very satisfied"],
    5: ["Very dissatisfied", "Dissatisfied", NEITHER_SAT, "Satisfied", "Very satisfied"],
    7: ["Very dissatisfied", "Dissatisfied", "Somewhat dissatisfied", NEITHER_SAT, "Somewhat satisfied", "Satisfied", "Very satisfied"],
  } },
  importance: { label: "Importance", points: {
    3: ["Not important", "Moderately important", "Very important"],
    4: ["Not at all important", "Slightly important", "Moderately important", "Very important"],
    5: ["Not at all important", "Slightly important", "Moderately important", "Very important", "Extremely important"],
    7: ["Not at all important", "Low importance", "Slightly important", "Neutral", "Moderately important", "Very important", "Extremely important"],
  } },
};
export const SCALE_POINTS: ScalePoints[] = [3, 4, 5, 7];
/** The original agreement scale (five points). */
export const LIKERT = SCALES.agreement.points[5];

export const DONT_KNOW: [string, string] = ["88", "Don't know"];
export const REFUSED: [string, string] = ["99", "Refused"];
export const OTHER: [string, string] = ["96", "Other, please specify"];

/** Codes of the 0/1 columns made for each option of a "choose all that apply" question (KoBoToolbox and ODK export 1 when chosen). */
export const MULTI_CODES: [string, string][] = [["1", "Yes"], ["0", "No"]];

const CHOICE_TYPES: QType[] = ["single", "multi", "yesno", "scale"];
export const hasChoices = (t: string) => (CHOICE_TYPES as string[]).includes(t);
export const allowsOther = (t: string) => t === "single" || t === "multi";
export const isNumeric = (t: string) => t === "number" || t === "integer";
export const asType = (t: string): QType => (QTYPES.some((x) => x.value === t) ? t : "text") as QType;
const asScale = (r: Pick<QRow, "scale" | "points">): { kind: ScaleKind; points: ScalePoints } => ({
  kind: (Object.keys(SCALES) as ScaleKind[]).includes(r.scale as ScaleKind) ? (r.scale as ScaleKind) : "agreement",
  points: (SCALE_POINTS as number[]).includes(Number(r.points)) ? (Number(r.points) as ScalePoints) : 5,
});
const yes = (v: string | undefined) => v === "yes";

/** The options written for a choice question, one per line or separated by semicolons. */
export const listedOptions = (r: Pick<QRow, "options">) => r.options.split(/[;\n]/).map((o) => o.trim()).filter(Boolean);

/** A row's answer codes and labels in order, including Don't know (88), Refused (99) and Other (96) when chosen. */
export function choicesFor(r: Pick<QRow, "type" | "options" | "dk" | "refused" | "other" | "scale" | "points">): [string, string][] {
  const type = asType(r.type);
  if (!hasChoices(type)) return [];
  const out: [string, string][] = type === "yesno" ? [["1", "Yes"], ["0", "No"]]
    : type === "scale" ? (() => { const s = asScale(r); return SCALES[s.kind].points[s.points].map((l, k): [string, string] => [String(k + 1), l]); })()
    : listedOptions(r).map((o, k): [string, string] => [String(k + 1), o]);
  if (allowsOther(type) && yes(r.other)) out.push(OTHER);
  if (yes(r.dk)) out.push(DONT_KNOW);
  if (yes(r.refused)) out.push(REFUSED);
  return out;
}

export type Question = {
  /** Stable id: skip logic and the editor refer to questions by it. */
  id: string;
  /** Question number on the form; 0 for notes, which are not numbered. */
  n: number;
  section: string; text: string; type: QType;
  /** Answer codes and labels in order. */
  choices: [string, string][];
  /** The answer labels (same order as choices). */
  options: string[];
  required: boolean; unit: string; variable: string; varType: string;
  /** Code to label, e.g. { "1": "Yes", "0": "No" }. */
  codes: Record<string, string>;
  /** Skip logic: asked only when an earlier question (id, shown as number n) has this answer. */
  showIf: { id: string; n: number; value: string } | null;
  /** Allowed range for number questions (either end may be open). */
  min: number | null; max: number | null;
  scale: { kind: ScaleKind; points: ScalePoints } | null;
  other: boolean;
  /** Second-language question text and answer labels (same order as choices); "" where not translated. */
  text2: string; labels2: string[];
};

/** The first language's name in XLSForm column headers. */
export const MAIN_LANGUAGE = "English (en)";

/** A second language as written in XLSForm headers, e.g. "Luganda (lg)". Colons and control characters are removed. */
export function languageLabel(raw: string | undefined): string {
  return (raw ?? "").replace(/[:\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);
}

/** Numbers (or note texts) of items missing a translation for the question or any answer. */
export function untranslated(qs: Question[]): string[] {
  return qs.filter((q) => !q.text2 || q.labels2.some((l) => !l)).map((q) => (q.n ? String(q.n) : `note "${q.text.slice(0, 24)}"`));
}

/**
 * One column of the dataset. Most questions make one; a "choose all that apply" question makes one 0/1 column per option and
 * a GPS question makes latitude, longitude, altitude and precision columns. exportColumn is the header KoBoToolbox gives it
 * when exported with XML values and headers (q4_symptoms/1, _q9_location_latitude); a slash is not allowed in variable names,
 * so the variable is q4_symptoms_1 (Stata turns the slash into _ on import).
 */
export type QVariable = {
  variable: string; exportColumn: string; label: string; option: string | null;
  /** Type for the protocol. */
  varType: ProtocolType;
  /** Type shown in the codebook (time is stored as text in the protocol). */
  codebookType: string;
  codes: [string, string][]; unit: string; range: string; question: Question;
  /** When this column is filled, if not simply when its question is asked (the "Other" text). */
  askedIf?: string;
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const num = (v: number) => String(v);
const codeFor = (q: Question, answer: string) => q.choices.find(([, o]) => o === answer)?.[0] ?? "";
/** "Question 3", or "The note ..." for notes, in messages. */
export const questionLabel = (q: Pick<Question, "n" | "text">) => (q.n ? `Question ${q.n}` : `The note "${q.text.slice(0, 40)}"`);

/** The allowed range in words: "0 to 120", "at least 0", "at most 120", or "" when open. */
export function rangeText(q: Pick<Question, "min" | "max">): string {
  if (q.min !== null && q.max !== null) return `${num(q.min)} to ${num(q.max)}`;
  if (q.min !== null) return `at least ${num(q.min)}`;
  if (q.max !== null) return `at most ${num(q.max)}`;
  return "";
}

const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

/**
 * Gives every row a unique id (keeping valid ones) and turns old "3 = Yes" skip logic into a reference by id. Numbers in the
 * old form count the rows that have question text, as they did when it was written. Ids made here depend only on position,
 * so reading the same rows twice gives the same ids.
 */
export function normalizeRows(rows: QRow[]): { ok: true; rows: (QRow & { id: string })[] } | { ok: false; error: string } {
  const seen = new Set<string>();
  const withIds = rows.map((r) => {
    const id = r.id && ID_RE.test(r.id) && !seen.has(r.id) ? r.id : "";
    if (id) seen.add(id);
    return { ...r, id };
  });
  let k = 1;
  for (const r of withIds) {
    if (r.id) continue;
    while (seen.has(`r${k}`)) k++;
    r.id = `r${k}`;
    seen.add(r.id);
  }
  const used = withIds.filter((r) => r.text.trim());
  for (const [i, r] of used.entries()) {
    const raw = (r.showIf ?? "").trim();
    if (r.showIfId || !raw) continue;
    const m = /^q?(\d{1,3})\s*=\s*(.+)$/i.exec(raw);
    if (!m) return { ok: false, error: `Question ${i + 1}: write the condition as a question number and an answer, for example "3 = Yes".` };
    const n = Number(m[1]);
    if (n < 1 || n > used.length) return { ok: false, error: `Question ${i + 1} can only depend on an earlier question.` };
    r.showIfId = used[n - 1].id;
    r.showIfValue = m[2].trim();
    r.showIf = "";
  }
  return { ok: true, rows: withIds };
}

/**
 * The version of a saved questionnaire's definition, which says how its questions are worded. The questions are built again from the saved
 * rows each time a form is opened, so a new wording rule takes a new version and forms published before it stay as they were.
 *   1  every question ends in "?", rating-scale statements too
 *   2  a rating-scale item has a "?" only when one was typed (since 30 December 2026)
 */
export type DefinitionVersion = 1 | 2;
export const DEFINITION_VERSION: DefinitionVersion = 2;

/** A question's text as it stands on the form. The "?" is added here, except on a rating scale, where the item is often a statement. */
function wording(raw: string, type: QType, version: DefinitionVersion): string {
  const typed = raw.trim();
  if (type === "note") return cap(typed);
  const bare = typed.replace(/\?*$/, "");
  if (type === "scale" && version > 1) return cap(bare.trimEnd()) + (typed.endsWith("?") ? "?" : "");
  return cap(bare) + (/[a-z)]$/i.test(bare) ? "?" : "");
}

/** Rows as written to numbered questions. For a questionnaire saved to a project, pass definitionVersion() of its definition. */
export function buildQuestionnaire(rows: QRow[], version: DefinitionVersion = DEFINITION_VERSION): { ok: true; questions: Question[]; warnings: string[] } | { ok: false; error: string } {
  const normal = normalizeRows(rows);
  if (!normal.ok) return normal;
  const used = normal.rows.filter((r) => r.text.trim());
  if (!used.some((r) => asType(r.type) !== "note")) return { ok: false, error: "Add at least one question." };
  const taken = new Set<string>();
  const warnings: string[] = [];
  const questions: Question[] = [];
  let n = 0, notes = 0;
  for (const r of used) {
    const type = asType(r.type);
    const isNote = type === "note";
    const text = wording(r.text, type, version);
    const qn = isNote ? 0 : ++n;
    const label = questionLabel({ n: qn, text });
    const choices = choicesFor(r);
    if (hasChoices(type) && type !== "yesno" && type !== "scale" && (yes(r.dk) || yes(r.refused) || (allowsOther(type) && yes(r.other))) && listedOptions(r).length >= 88) {
      return { ok: false, error: `${label} has too many options to add Don't know (88), Refused (99) or Other (96) without clashing codes.` };
    }
    let variable: string;
    if (isNote) {
      variable = uniqueSlug(`note_${++notes}`, taken);
    } else {
      const slug = uniqueSlug(r.text.split(/\s+/).slice(0, 6).join(" "), taken);
      taken.add(slug);
      variable = `q${qn}_${slug}`.slice(0, 40);
    }
    taken.add(variable);
    let min: number | null = null, max: number | null = null;
    if (isNumeric(type)) {
      for (const [end, raw] of [["lowest", r.min], ["highest", r.max]] as const) {
        const t = (raw ?? "").trim();
        if (!t) continue;
        const v = Number(t);
        if (!/^-?\d+(\.\d+)?$/.test(t) || !Number.isFinite(v)) return { ok: false, error: `${label}: the ${end} allowed value must be a number, for example 0 or 120.` };
        if (type === "integer" && !Number.isInteger(v)) return { ok: false, error: `${label} asks for a whole number, so its ${end} allowed value must be a whole number.` };
        if (end === "lowest") min = v; else max = v;
      }
      if (min !== null && max !== null && min >= max) return { ok: false, error: `${label}: the lowest allowed value (${num(min)}) must be below the highest (${num(max)}).` };
    }
    questions.push({
      id: r.id, n: qn, section: r.section.trim(), text, type, choices, options: choices.map(([, l]) => l),
      required: !isNote && r.required !== "no",
      unit: isNumeric(type) ? r.unit.trim() : "", variable, varType: QTYPES.find((t) => t.value === type)!.varType ?? "text",
      codes: Object.fromEntries(choices), showIf: null, min, max, scale: type === "scale" ? asScale(r) : null, other: allowsOther(type) && yes(r.other),
      text2: (r.text2 ?? "").trim().replace(/\s+/g, " "), labels2: ((l) => choices.map((_, k) => (l[k] ?? "").trim()))((r.options2 ?? "").split("\n")),
    });
  }
  // Skip logic: an earlier question with answer options, and one of its answers.
  const index = new Map(questions.map((q, i) => [q.id, i]));
  for (const [i, r] of used.entries()) {
    if (!r.showIfId) continue;
    const q = questions[i], label = questionLabel(q);
    const j = index.get(r.showIfId);
    if (j === undefined) return { ok: false, error: `${label} depends on a question that is no longer in the questionnaire. Choose another or ask it always.` };
    if (j >= i) return { ok: false, error: `${label} can only depend on an earlier question.` };
    const src = questions[j];
    if (!src.choices.length) return { ok: false, error: `${label} depends on ${questionLabel(src).toLowerCase()}, which has no answer options to compare with.` };
    const want = (r.showIfValue ?? "").trim();
    const hit = src.options.find((o) => norm(o) === norm(want));
    if (!hit) return { ok: false, error: `${label}: "${want}" is not an answer to question ${src.n} (${src.options.join("; ")}).` };
    q.showIf = { id: src.id, n: src.n, value: hit };
    if (q.required) warnings.push(`${label} is asked only if question ${src.n} is "${hit}", so it is required only then.`);
  }
  const seen = new Map<string, number>();
  for (const q of questions) {
    if (q.type === "note") continue;
    const k = norm(q.text);
    if (seen.has(k)) warnings.push(`Questions ${seen.get(k)} and ${q.n} are the same.`);
    else seen.set(k, q.n);
    const listed = q.choices.filter(([c]) => c !== OTHER[0] && c !== DONT_KNOW[0] && c !== REFUSED[0]);
    if ((q.type === "single" || q.type === "multi") && listed.length < 2) warnings.push(`Question ${q.n} needs at least two answer options.`);
    if (new Set(q.options.map(norm)).size !== q.options.length) warnings.push(`Question ${q.n} has repeated answer options.`);
    if (/\b(and|or)\b/i.test(q.text) && q.text.split(" ").length > 6 && q.type !== "multi") warnings.push(`Question ${q.n} may ask two things at once (double-barrelled): "${q.text}". Split it into two questions.`);
    if (/\b(don't you|do not you|wouldn't you|isn't it|surely|obviously|everyone knows)\b/i.test(q.text)) warnings.push(`Question ${q.n} may be a leading question. Ask neutrally.`);
    if (/\b(always|never|all the time)\b/i.test(q.text)) warnings.push(`Question ${q.n} uses an absolute word (always or never). People struggle to answer these accurately.`);
    if (isNumeric(q.type) && !q.unit) warnings.push(`Question ${q.n} asks for a number without a unit.`);
    if (q.text.split(" ").length > 30) warnings.push(`Question ${q.n} is very long. Shorter questions are easier to answer reliably.`);
  }
  if (n > 40) warnings.push(`${n} questions is long. Long questionnaires lower response quality. Keep only what the objectives need.`);
  warnings.push("Use a validated scale where one exists for what you are measuring, and pilot-test any new questions on a few people before use.");
  return { ok: true, questions, warnings };
}

const otherVariable = (q: Question): QVariable => ({
  variable: `${q.variable}_other`, exportColumn: `${q.variable}_other`, label: `${q.text} Other (specified)`, option: null, varType: "text", codebookType: "text",
  codes: [], unit: "", range: "", question: q, askedIf: q.type === "multi" ? `${q.variable}_${OTHER[0]} = 1` : `${q.variable} = ${OTHER[0]}`,
});

const GPS_PARTS: [string, string, string][] = [["latitude", "Latitude", "decimal degrees"], ["longitude", "Longitude", "decimal degrees"], ["altitude", "Altitude", "metres"], ["precision", "Precision", "metres"]];

export function questionVariables(q: Question): QVariable[] {
  if (q.type === "note") return [];
  if (q.type === "gps") {
    return GPS_PARTS.map(([part, label, unit]) => ({ variable: `${q.variable}_${part}`, exportColumn: `_${q.variable}_${part}`, label: `${q.text} ${label}`, option: null, varType: "continuous", codebookType: "continuous", codes: [], unit, range: "", question: q }));
  }
  const base: QVariable[] = q.type === "multi"
    ? q.choices.map(([code, label]) => ({ variable: `${q.variable}_${code}`, exportColumn: `${q.variable}/${code}`, label: `${q.text} ${label}`, option: label, varType: "binary", codebookType: "binary", codes: MULTI_CODES, unit: "", range: "", question: q }))
    : [{ variable: q.variable, exportColumn: q.variable, label: q.text, option: null, varType: q.varType as ProtocolType, codebookType: q.type === "time" ? "time" : q.varType, codes: q.choices, unit: q.unit, range: rangeText(q), question: q }];
  return q.other ? [...base, otherVariable(q)] : base;
}

/** The skip-logic condition as a check on stored data, for example "q2_smoke = 1" or "q4_symptoms_2 = 1". */
function askedIf(q: Question, byId: Map<string, Question>): string {
  if (!q.showIf) return "";
  const src = byId.get(q.showIf.id)!;
  const code = codeFor(src, q.showIf.value);
  return src.type === "multi" ? `${src.variable}_${code} = 1` : `${src.variable} = ${code}`;
}

export function questionnaireText(qs: Question[], language = ""): string {
  const both = (a: string, b: string) => (language && b ? `${a} / ${b}` : a);
  const out: string[] = [];
  const byId = new Map(qs.map((q) => [q.id, q]));
  let section = "";
  for (const q of qs) {
    if (q.section && q.section !== section) { section = q.section; out.push(`\n${section.toUpperCase()}`); }
    const cond = q.showIf ? (byId.get(q.showIf.id)!.type === "multi" ? `(Ask only if "${q.showIf.value}" was chosen in question ${q.showIf.n})` : `(Ask only if question ${q.showIf.n} is "${q.showIf.value}")`) : "";
    if (q.type === "note") {
      out.push(`NOTE: ${both(q.text, q.text2)}`);
      if (cond) out.push(`   ${cond.replace("Ask only", "Read only")}`);
      continue;
    }
    out.push(`${q.n}. ${both(q.text, q.text2)}${q.required ? "" : " (optional)"}`);
    if (cond) out.push(`   ${cond}`);
    if (q.type === "multi") out.push("   (select all that apply)");
    const range = rangeText(q);
    if (q.choices.length) out.push(...q.choices.map(([c, o], k) => (c === OTHER[0] ? `   [ ] ${both(o, q.labels2[k])}: ____________________` : `   [ ] ${both(o, q.labels2[k])}`)));
    else if (isNumeric(q.type)) out.push(`   ______ ${q.unit}${range ? ` (${range})` : ""}`.trimEnd());
    else if (q.type === "date") out.push("   __ / __ / ____");
    else if (q.type === "time") out.push("   __ : __ (24-hour clock)");
    else if (q.type === "gps") out.push("   Latitude __________  Longitude __________ (decimal degrees)");
    else out.push("   ____________________________");
  }
  return out.join("\n").trim();
}

/** CSV for downloads made from user text (codebooks, dictionaries, references, evidence tables). Formula-like cells are neutralised. */
export const toCsv = (head: string[], rows: string[][]) => [head, ...rows].map((r) => r.map(safeCsvField).join(",")).join("\n");

/** One row per dataset column: a "choose all that apply" question has a 0/1 row for each option. Notes make no row. */
export function codebookCsv(qs: Question[]): string {
  const byId = new Map(qs.map((q) => [q.id, q]));
  return toCsv(["variable", "kobo_column", "question", "type", "values", "unit", "range", "required", "section", "asked_if"], qs.flatMap((q) => questionVariables(q).map((v) => [
    v.variable, v.exportColumn, v.label, v.codebookType, v.codes.map(([c, o]) => `${c}=${o}`).join("; "), v.unit, v.range, q.required ? "yes" : "no", q.section, v.askedIf ?? askedIf(q, byId),
  ])));
}

// ---- XLSForm (KoBoToolbox, ODK Collect, SurveyCTO) ----

const XLS_TYPE: Record<QType, string> = { single: "select_one", multi: "select_multiple", yesno: "select_one", scale: "select_one", number: "decimal", integer: "integer", date: "date", time: "time", text: "text", gps: "geopoint", note: "note" };
/** Cells stay on one line: tabs and line breaks become spaces, other control characters are dropped. */
const cell = (s: string) => s.replace(/\s*[\t\r\n]+\s*/g, " ").replace(/[\u0000-\u001f\u007f]/g, "");

/** A form_id for the settings sheet: letters, digits and underscores, starting with a letter. */
export function formId(title: string): string {
  if (!/[a-z0-9]/i.test(title)) return "questionnaire";
  const s = slugify(title).slice(0, 40).replace(/_+$/, "");
  return /^[a-z]/.test(s) ? s : `form_${s}`.replace(/_+$/, "");
}

export type XlsformSheets = { survey: string[][]; choices: string[][]; settings: string[][] };

/** The "relevant" expression for a question's skip logic. */
function relevantFor(q: Question, byId: Map<string, Question>): string {
  if (!q.showIf) return "";
  const src = byId.get(q.showIf.id)!;
  const code = codeFor(src, q.showIf.value);
  return src.type === "multi" ? `selected(\${${src.variable}}, '${code}')` : `\${${src.variable}} = '${code}'`;
}

/**
 * The questionnaire as an XLSForm: "survey", "choices" and "settings" sheets, ready to write to an .xlsx for KoBoToolbox or ODK.
 * Choice lists are named after the question's variable; skip logic becomes a "relevant" expression on the stored code; a
 * number range becomes a constraint with a message; "Other" adds a text question shown only when Other is chosen.
 */
export function xlsform(qs: Question[], title = "Questionnaire", language = ""): XlsformSheets {
  const byId = new Map(qs.map((q) => [q.id, q]));
  const lang = languageLabel(language);
  // With a second language every text column comes twice, label::English (en) and label::<language>. A missing translation
  // repeats the English, so the form still shows something; the tool lists what is untranslated.
  const tx = (col: string) => (lang ? [`${col}::${MAIN_LANGUAGE}`, `${col}::${lang}`] : [col]);
  const two = (en: string, other = "") => (lang ? [en, en ? other || en : ""] : [en]);
  const head = ["type", "name", ...tx("label"), "required", "relevant", "constraint", ...tx("constraint_message"), ...tx("hint")];
  const blank = (type: string, name = "", label = "") => [type, name, ...two(label), "", "", "", ...two(""), ...two("")];
  const survey: string[][] = [head];
  const choices: string[][] = [["list_name", "name", ...tx("label")]];
  let section = "", group = 0;
  for (const q of qs) {
    if (q.section !== section) {
      if (section) survey.push(blank("end_group"));
      section = q.section;
      if (section) { group++; survey.push(blank("begin_group", `section_${group}`, cell(section))); }
    }
    const list = q.choices.length ? q.variable : "";
    const relevant = relevantFor(q, byId);
    let constraint = "", message = "";
    if (isNumeric(q.type)) {
      constraint = [q.min !== null ? `. >= ${num(q.min)}` : "", q.max !== null ? `. <= ${num(q.max)}` : ""].filter(Boolean).join(" and ");
      const range = rangeText(q);
      message = range ? `Enter ${q.type === "integer" ? "a whole number" : "a number"} ${q.min !== null && q.max !== null ? `from ${range}` : range}${q.unit ? ` ${q.unit}` : ""}.` : "";
    } else if (q.type === "multi") {
      // Don't know and Refused cannot be ticked together with another answer.
      const solo = q.choices.filter(([c]) => c === DONT_KNOW[0] || c === REFUSED[0]);
      if (solo.length) {
        constraint = solo.map(([c]) => `not(selected(., '${c}') and count-selected(.) > 1)`).join(" and ");
        message = `${solo.map(([, l]) => l).join(" or ")} cannot be chosen with other answers.`;
      }
    }
    survey.push([list ? `${XLS_TYPE[q.type]} ${list}` : XLS_TYPE[q.type], q.variable, ...two(cell(q.text), cell(q.text2)), q.required ? "yes" : "", relevant, constraint, ...two(cell(message)), ...two(q.unit ? cell(`In ${q.unit}`) : "")]);
    if (q.other) {
      const when = `selected(\${${q.variable}}, '${OTHER[0]}')`;
      const otherLabel2 = q.labels2[q.choices.findIndex(([c]) => c === OTHER[0])] ?? "";
      survey.push(["text", `${q.variable}_other`, ...two("Please specify the other answer", cell(otherLabel2)), q.required ? "yes" : "", relevant ? `${relevant} and ${when}` : when, "", ...two(""), ...two("")]);
    }
    q.choices.forEach(([code, label], k) => choices.push([list, code, ...two(cell(label), cell(q.labels2[k]))]));
  }
  if (section) survey.push(blank("end_group"));
  const t = cell(title.trim()) || "Questionnaire";
  return { survey, choices, settings: lang ? [["form_title", "form_id", "default_language"], [t, formId(t), MAIN_LANGUAGE]] : [["form_title", "form_id"], [t, formId(t)]] };
}

/** A questionnaire saved to a project: the builder's own inputs. */
export type QuestionnaireDefinition = { v: DefinitionVersion; title: string; language: string; rows: QRow[] };

/** The version a stored definition was saved with; one that does not say counts as the first. */
export function definitionVersion(def: unknown): DefinitionVersion {
  return (def as Partial<QuestionnaireDefinition> | null | undefined)?.v === 2 ? 2 : 1;
}

/** Reads a stored definition back into the tool's inputs. Unknown shapes give empty inputs rather than an error. */
export function definitionInputs(def: unknown): { title: string; lang2: string; rows: string } {
  const d = (def && typeof def === "object" ? def : {}) as Partial<QuestionnaireDefinition>;
  return { title: typeof d.title === "string" ? d.title : "", lang2: typeof d.language === "string" ? d.language : "", rows: JSON.stringify(Array.isArray(d.rows) ? d.rows : []) };
}
