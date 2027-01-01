// What each column holds, as "Prepare with AI" needs to know it: a yes/no answer (and how yes is written), a measurement, a category,
// a date, or something private that stays out of every AI request (IDs, names, dates of birth, phone numbers, free text).
// Fixed rules, no AI. Pure, for tests.

import { isMissing, nRows, type Cell, type Dataset, type Variable } from "../types";

/** The stored values, as text, that mean yes, no and not known ("Not examined"). */
export type YesNo = { yes: string[]; no: string[]; unknown: string[] };
export type PrivateReason = "id" | "name" | "birth" | "phone" | "contact" | "text";
export type ColumnKind = "yesno" | "number" | "category" | "date" | "acuity" | "two_codes" | "private" | "empty";
export type ColumnInfo = {
  name: string; label: string; kind: ColumnKind; index: number; variable: Variable;
  /** Why a private column stays out of AI requests. */
  why?: PrivateReason;
  yesNo?: YesNo;
  /** Each different answer with how many rows have it, most common first. Empty above MAX_ANSWERS different answers. */
  answers: { value: string; label?: string; count: number }[];
  distinct: number; filled: number; blank: number;
  min?: number; max?: number;
};

/** A text column with more different answers than this is read as free text, not as a category. */
export const MAX_ANSWERS = 60;

const fold = (s: string) => s.trim().toLowerCase().replace(/[’']/g, "").replace(/[\s_-]+/g, " ");
const YES = new Set(["yes", "y", "true", "present", "positive", "pos", "+", "chosen", "checked", "ticked"]);
const NO = new Set(["no", "n", "false", "absent", "negative", "neg", "-", "none", "not present", "not chosen", "unchecked", "not ticked"]);
const UNKNOWN = new Set([
  "unknown", "not known", "dont know", "do not know", "dk", "not examined", "not done", "not assessed", "not tested", "not recorded", "not applicable",
  "na", "n/a", "unsure", "not sure", "refused", "missing", "ungradable", "not gradable",
]);

/** A name or label as lower-case words: "iopRE", "iop_re" and "IOP (RE)" all give iop, re. */
export function words(s: string): string[] {
  return s.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/([a-z\d])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

const THING = new Set(["drug", "medicine", "medication", "school", "hospital", "facility", "site", "district", "clinic", "village", "ward", "region", "test", "product", "brand", "diagnosis", "county", "parish"]);
const NUMBERED = new Set(["file", "hospital", "record", "registration", "patient", "participant", "study", "inpatient", "outpatient", "ip", "op", "ipd", "opd", "serial", "admission", "case", "folder", "insurance", "national", "form", "questionnaire"]);
const TEXT = new Set(["comment", "comments", "note", "notes", "remark", "remarks", "narrative", "specify", "description", "explain", "explanation", "verbatim"]);

/** Private by what the column is called. Free text is decided with its values (see describe). */
function privateName(v: Variable): PrivateReason | null {
  for (const w of [words(v.name), words(v.label ?? "")]) {
    const has = (...xs: string[]) => xs.some((x) => w.includes(x));
    if (has("dob", "birthdate", "birthday", "dateofbirth", "yob", "yearofbirth") || (has("birth", "born") && has("date", "dt", "year", "yr", "month", "day", "when"))) return "birth";
    if (has("phone", "telephone", "tel", "mobile", "whatsapp", "msisdn", "cellphone", "phonenumber") || (has("contact") && has("no", "number", "details", "phone"))) return "phone";
    if (has("email", "mail", "address", "gps", "latitude", "longitude", "coordinates", "postcode", "zipcode")) return "contact";
    if (has("surname", "firstname", "lastname", "fullname", "forename", "initials", "signature", "patientname", "nickname", "interviewer", "enumerator")) return "name";
    if (has("name", "names") && !w.some((x) => THING.has(x))) return "name";
    if (has("id", "ids", "uid", "pid", "uuid", "mrn", "nin", "passport", "barcode", "identifier", "idno", "studyid", "patientid")) return "id";
    if (has("no", "num", "number", "code") && w.some((x) => NUMBERED.has(x)) && w.length <= 4 && !has("of")) return "id";
  }
  return null;
}

const ACUITY = /^(?:(?:6|20|3|1)\/\d{1,3}(?:\.\d+)?\s*[+-]?\d?|(?:cf|fc|hm|pl|lp|npl|nlp)\b.*)$/i;

/** How a yes/no column writes yes and no, from its labels or its own words; null when it is not a yes/no column. */
export function yesNoOf(v: Variable, answers: { value: string }[]): YesNo | null {
  const out: YesNo = { yes: [], no: [], unknown: [] };
  if (!answers.length || answers.length > 12) return null;
  const labelled = !!v.valueLabels && answers.some((a) => v.valueLabels![a.value] !== undefined);
  for (const { value } of answers) {
    const t = fold(v.valueLabels?.[value] ?? value);
    // A bare 1 or 0 is yes or no only when the column has no labels that say otherwise.
    if (YES.has(t) || (!labelled && t === "1")) out.yes.push(value);
    else if (NO.has(t) || (!labelled && t === "0")) out.no.push(value);
    else if (UNKNOWN.has(t)) out.unknown.push(value);
    else return null;
  }
  return out.yes.length || out.no.length ? out : null;
}

function describe(d: Dataset, j: number): ColumnInfo {
  const v = d.variables[j], col = d.columns[j], n = nRows(d);
  const counts = new Map<string, number>();
  let filled = 0, min = Infinity, max = -Infinity, chars = 0, allWhole = true, big = 0;
  for (const c of col) {
    if (isMissing(v, c)) continue;
    filled++;
    const k = String(c); chars += k.length;
    counts.set(k, (counts.get(k) ?? 0) + 1);
    if (typeof c === "number") { if (c < min) min = c; if (c > max) max = c; if (!Number.isInteger(c)) allWhole = false; if (Number.isInteger(c) && Math.abs(c) >= 1e8) big++; }
  }
  const distinct = counts.size;
  const sorted = distinct <= MAX_ANSWERS ? [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([value, count]) => ({ value, label: v.valueLabels?.[value], count })) : [];
  const base = { name: v.name, label: v.label?.trim() || v.name, index: j, variable: v, answers: sorted, distinct, filled, blank: n - filled };
  const hidden = (why: PrivateReason): ColumnInfo => ({ ...base, kind: "private", why });

  if (v.role === "id") return hidden("id");
  const byName = privateName(v);
  if (byName) return hidden(byName);
  if (!filled) return { ...base, kind: "empty" };
  if (v.type === "date") return words(`${v.name} ${v.label ?? ""}`).includes("birth") ? hidden("birth") : { ...base, kind: "date" };
  const yesNo = yesNoOf(v, sorted);
  if (yesNo) return { ...base, kind: "yesno", yesNo };
  if (v.type === "numeric") {
    if (big / filled >= 0.5) return hidden("phone");
    // 1, 2, 3 ... with no repeats is a row or record number.
    if (filled >= 5 && allWhole && distinct === filled && max - min + 1 === filled) return hidden("id");
    if (v.valueLabels && Object.keys(v.valueLabels).length && distinct <= MAX_ANSWERS && v.measure !== "scale") return { ...base, kind: "category" };
    if (distinct === 2 && sorted.every((a) => a.value === "1" || a.value === "2")) return { ...base, kind: "two_codes" };
    if (v.measure !== "scale" && distinct <= MAX_ANSWERS) return { ...base, kind: "category" };
    return { ...base, kind: "number", min, max };
  }
  const values = [...counts.keys()];
  const share = (f: (s: string) => boolean) => values.reduce((s, x) => s + (f(x) ? counts.get(x)! : 0), 0) / filled;
  if (share((s) => ACUITY.test(s.trim())) >= 0.6) return { ...base, kind: "acuity" };
  if (share((s) => /^\+?[\d\s().-]{9,18}$/.test(s) && s.replace(/\D/g, "").length >= 9) >= 0.5) return hidden("phone");
  if (share((s) => /\S+@\S+\.\S+/.test(s)) >= 0.5) return hidden("contact");
  const named = [...words(v.name), ...words(v.label ?? "")].some((w) => TEXT.has(w));
  if (named || distinct > MAX_ANSWERS || chars / filled > 40 || (filled >= 5 && distinct === filled) || (filled >= 20 && distinct / filled > 0.5)) return hidden("text");
  return { ...base, kind: "category" };
}

const cache = new WeakMap<Dataset, ColumnInfo[]>();
const byColumn = new WeakMap<Cell[], ColumnInfo>();
/** One column, described once while neither its cells nor its variable change, so adding a column to a dataset describes only the new one. */
function once(d: Dataset, j: number): ColumnInfo {
  const hit = byColumn.get(d.columns[j]);
  if (hit && hit.variable === d.variables[j]) return hit.index === j ? hit : { ...hit, index: j };
  const c = describe(d, j);
  byColumn.set(d.columns[j], c);
  return c;
}
/** Every column of a dataset, described once for each dataset object. */
export function describeColumns(d: Dataset): ColumnInfo[] {
  let c = cache.get(d);
  if (!c) { c = d.variables.map((_, j) => once(d, j)); cache.set(d, c); }
  return c;
}

// --- What one row is -----------------------------------------------------------------------------------------------------------------

const EYE_WORDS = new Set(["right", "left", "right eye", "left eye", "re", "le", "od", "os", "r", "l", "rt", "lt", "rightonly", "r eye", "l eye"]);
const RIGHT = new Set(["right", "right eye", "re", "od", "r", "rt", "r eye"]);

export type RowUnit = {
  /** What the counts count. */
  one: string; many: string;
  /** Each eye has its own row: the column that says which eye, and the one that says whose. */
  eyeRows?: { eye: string; id: string | null };
};

const PEOPLE: [RegExp, string, string][] = [[/participant|respondent|subject/, "participant", "participants"], [/child|pupil|student|learner/, "child", "children"]];

/** What a row stands for: a patient, one eye of a patient, or just a row when the dataset does not say. */
export function rowUnit(d: Dataset): RowUnit {
  const info = describeColumns(d);
  const ids = info.filter((c) => c.variable.role === "id" || (c.why === "id" && c.filled > 0));
  const id = ids.find((c) => c.variable.role === "id") ?? ids.find((c) => c.distinct < c.filled) ?? ids[0];
  const repeated = !!id && id.distinct < id.filled;
  const eye = info.find((c) => {
    if (c.kind === "private" || c.kind === "date" || c.kind === "number" || !words(`${c.name} ${c.label}`).some((w) => w === "eye" || w === "laterality" || w === "side")) return false;
    const seen = c.answers.map((a) => ({ t: fold(a.label ?? a.value), n: a.count }));
    if (!seen.length || !seen.every((s) => EYE_WORDS.has(s.t))) return false;
    const right = seen.filter((s) => RIGHT.has(s.t)).reduce((s, x) => s + x.n, 0), left = c.filled - right;
    if (!right || !left) return false;
    return repeated || (!id && words(c.name).join("") === "eye" && Math.abs(right - left) / c.filled <= 0.1);
  });
  if (eye) return { one: "eye", many: "eyes", eyeRows: { eye: eye.name, id: id?.name ?? null } };
  if (!id || repeated) return { one: "row", many: "rows" };
  const said = `${id.name} ${id.label}`.toLowerCase();
  const p = PEOPLE.find(([re]) => re.test(said));
  return p ? { one: p[1], many: p[2] } : { one: "patient", many: "patients" };
}
export const countOf = (n: number, u: RowUnit) => `${n.toLocaleString("en-GB")} ${n === 1 ? u.one : u.many}`;

// --- Writing expressions ---------------------------------------------------------------------------------------------------------------

/** A column name as the expression language reads it. */
export const ref = (name: string) => (/^[A-Za-z_][A-Za-z0-9_.]*$/.test(name) ? name : `\`${name}\``);
/** A stored value, written for the type of its column. */
export const literal = (v: Variable, value: string) => (v.type === "numeric" ? value : `"${value.replace(/[\\"]/g, "\\$&")}"`);
/** An expression whose value is missing. */
const MISSING = 'number("")';

const oneOf = (c: ColumnInfo, values: string[]) => (values.length === 1 ? `${ref(c.name)} == ${literal(c.variable, values[0])}` : `(${values.map((x) => `${ref(c.name)} == ${literal(c.variable, x)}`).join(" or ")})`);

/**
 * 1 when a yes/no column says yes, 0 when it says no, missing when it is blank or not known, using the values really in the column.
 * With `blankIsNo`, an empty cell is 0. "Not examined" and the like are answers, not blanks, so they stay missing either way.
 */
export function yesExpr(c: ColumnInfo, blankIsNo = false): string {
  const { yes, no, unknown } = c.yesNo!;
  const no0 = no.length ? oneOf(c, no) : "";
  if (!unknown.length) {
    const e = yes.length ? oneOf(c, yes) : `1 - (${no0})`;
    return blankIsNo ? `coalesce(${e}, 0)` : yes.length > 1 || !yes.length ? e : `(${e})`;
  }
  const e = `ifelse(${oneOf(c, unknown)}, ${MISSING}, ${yes.length ? oneOf(c, yes) : "0"})`;
  return blankIsNo ? `ifelse(is_missing(${ref(c.name)}), 0, ${e})` : e;
}

/**
 * A category read as a yes/no answer: the answers that mean nothing was found, those that mean not known, and every other answer as yes.
 * Null when an answer named is not there, so nothing is read by guessing.
 */
export function asFinding(c: ColumnInfo, no: string[], unknown: string[]): ColumnInfo | null {
  const all = c.answers.map((a) => a.value);
  if (c.kind !== "category" || !all.length || [...no, ...unknown].some((x) => !all.includes(x)) || no.some((x) => unknown.includes(x))) return null;
  return { ...c, yesNo: { yes: all.filter((x) => !no.includes(x) && !unknown.includes(x)), no, unknown } };
}
/** 1 for a finding, 0 for none, missing when blank or not known. Written from the answers that are not findings, which are the few. */
export function findingExpr(c: ColumnInfo, blankIsNo = false): string {
  const { no, unknown } = c.yesNo!, name = ref(c.name);
  const not = (xs: string[]) => xs.map((x) => `${name} != ${literal(c.variable, x)}`).join(" and ");
  const found = no.length ? `(${not(no)})` : `(not is_missing(${name}))`;
  const e = unknown.length ? `ifelse(${oneOf(c, unknown)}, ${MISSING}, ${found})` : no.length ? found : `ifelse(is_missing(${name}), ${MISSING}, 1)`;
  return blankIsNo ? (unknown.length ? `ifelse(is_missing(${name}), 0, ${e})` : `coalesce(${e}, 0)`) : e;
}

/** A cell read by a yes/no column: 1, 0, or null when blank or not known. */
export function readYes(c: ColumnInfo, cell: Cell): 1 | 0 | null {
  if (isMissing(c.variable, cell)) return null;
  const s = String(cell);
  return c.yesNo!.yes.includes(s) ? 1 : c.yesNo!.no.includes(s) ? 0 : null;
}

/** A new column name that is free, from any words: "Ocular manifestation" becomes ocular_manifestation. */
export function freeName(raw: string, taken: Iterable<string>, fallback = "new_column"): string {
  const used = new Set([...taken].map((t) => t.toLowerCase()));
  let s = raw.normalize("NFKD").replace(/[̀-ͯ]/g, "").trim().replace(/[^A-Za-z0-9_.]+/g, "_").replace(/^[_.]+|[_.]+$/g, "").slice(0, 58);
  if (!s) s = fallback;
  if (!/^[A-Za-z_]/.test(s)) s = `v_${s}`;
  if (!used.has(s.toLowerCase())) return s;
  for (let i = 2; ; i++) if (!used.has(`${s}_${i}`.toLowerCase())) return `${s}_${i}`;
}
