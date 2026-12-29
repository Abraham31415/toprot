// REDCap: a data dictionary (the form, uploaded first), the data that fit it (for REDCap's Data Import Tool) and a text file with the
// steps, for one zip. REDCap refuses a file when a value does not fit its field, so every field's type comes from the values the column
// really holds, and a column that no typed field can hold becomes plain text. docs/DATA_STUDIO.md lists REDCap's rules and their sources.

import { formId } from "@/lib/builders/questionnaire";
import { REDCAP_HEAD, redcapChoices, redcapRow, redcapText, type RedcapField } from "@/lib/builders/redcap";
import { csvCell, csvQuote, toCsv } from "../export";
import { isMissing, nRows, type Cell, type Dataset, type Variable } from "../types";
import { dateParts, safeNames } from "./common";

/** What an answer code may hold in REDCap. */
const CODE = /^[A-Za-z0-9._-]+$/;
/** More answer options than this go in a drop-down list instead of radio buttons. */
const RADIO_MAX = 10;
/** A labelled nominal or ordinal variable gets up to this many unlabelled values as answer options. With more, it is not a list of answers. */
const EXTRA_MAX = 20;
/** Text longer than this, or with line breaks, gets REDCap's larger Notes box. Both kinds of field hold the same amount. */
const NOTES_FROM = 100;
/** REDCap's limits: a field name (it only warns above 26 characters) and a record ID. */
const NAME_MAX = 100, ID_MAX = 100;

/**
 * Words that cannot be a field name. REDCap's help says it refuses new, return, continue, case, class and enum, and that submit, catch and
 * throw cause errors too, because they mean something in JavaScript. It publishes no full list, so JavaScript's other reserved words are
 * here as well, with target, which newer versions refuse.
 */
const WORDS = new Set(("break case catch class const continue debugger default delete do else enum export extends false finally for function if implements import in " +
  "instanceof interface let new null package private protected public return static submit super switch target this throw true try typeof var void while with yield").split(" "));

/** Names REDCap refuses or uses itself: "redcap_" columns (events, repeats, access groups) and the form's own status fields. One letter is made longer, as older guides ask for two. */
const refusedBy = (form: string) => (n: string) =>
  n.length < 2 || WORDS.has(n) || n.startsWith("redcap_") || [`${form}_complete`, `${form}_timestamp`, `${form}_return_code`].includes(n);

const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
/** The first few values, for a sentence. */
const some = (values: string[]) => { const u = [...new Set(values)]; return u.slice(0, 5).map((s) => (s.length > 40 ? `${s.slice(0, 40)}…` : s)).join(", ") + (u.length > 5 ? ", …" : ""); };

/** A number without an exponent (0.00000015, not 1.5e-7), which a whole-number field would refuse. */
export function plainNumber(n: number): string {
  const s = String(n), m = s.includes("e") ? /^(-?)(\d)(?:\.(\d+))?e([+-]\d+)$/.exec(s) : null;
  if (!m) return s;
  const digits = m[2] + (m[3] ?? ""), e = Number(m[4]);
  return m[1] + (e < 0 ? `0.${"0".repeat(-e - 1)}${digits}` : digits.padEnd(e + 1, "0"));
}

/** A cell, a label's code or a missing code as the text REDCap gets, so that all three match ("1", 1 and "1.0" of a numeric variable). */
const codeOf = (v: Variable, c: Cell): string => {
  if (c === null) return "";
  if (typeof c === "number") return plainNumber(c);
  return v.type === "numeric" && c.trim() !== "" && Number.isFinite(Number(c)) ? plainNumber(Number(c)) : c;
};

/** A stored date as "YYYY-MM-DD HH:MM:SS". Null when there is no such moment (31 February, 25:00, other text) or it has parts of a second. */
function stamp(c: Cell): { text: string; time: boolean } | null {
  const p = dateParts(c);
  if (!p) return null;
  // dateParts() counts on past the end of a month, a day or an hour, so what it understood has to be what the text says.
  const s = c as string, t = new Date(p.ms), at = (from: number) => Number(s.slice(from, from + 2));
  if (t.getUTCFullYear() !== Number(s.slice(0, 4)) || t.getUTCDate() !== at(8)) return null;
  if (!p.hasTime) return { text: `${s} 00:00:00`, time: false };
  if (t.getUTCHours() !== at(11) || t.getUTCMinutes() !== at(14) || /\.\d*[1-9]/.test(s)) return null;
  return { text: `${s.slice(0, 10)} ${s.slice(11, 16)}:${s.slice(17, 19) || "00"}`, time: true };
}

/** Label text. REDCap shows labels as HTML, where "<" before a character starts a tag and can hide what follows, so a space comes between. */
const labelText = (s: string) => redcapText(s).replace(/<=/g, "≤").replace(/<(?=\S)/g, "< ");

/**
 * REDCap runs on PHP, whose CSV reader can take a backslash before a quotation mark as part of the text and so miss the end of the cell
 * (php.net/fgetcsv, "escape"). A space after such a backslash prevents that.
 */
const phpSafe = (s: string) => (s.includes("\\") && /[",\r\n]/.test(s) ? s.replace(/\\(?="|$)/g, "\\ ") : s);

/**
 * A dictionary cell. Where csvCell() would put an apostrophe, to stop a spreadsheet from running the text as a formula, it gets a space,
 * which does not show in REDCap. An apostrophe would become part of the label, or of the first answer code ("'-9").
 */
const dictionaryCell = (s: string) => phpSafe(csvCell(s) === csvQuote(s) ? s : ` ${s}`);

/** Why a variable cannot be the record ID, or null when it can. REDCap needs one in every row, and rows that share one are merged or refused. */
function idProblem(v: Variable, col: Cell[]): string | null {
  const seen = new Set<string>();
  let blank = 0, repeated = 0, long = 0, refused = 0;
  for (const c of col) {
    const id = isMissing(v, c) ? "" : codeOf(v, c).trim();
    if (!id) { blank++; continue; }
    if (id.length > ID_MAX) long++;
    // REDCap names + & # ' and line breaks; the others here have special meanings in its pages and reports.
    if (/[+&#'"|<>\\\u0000-\u001f\u007f]/.test(id)) refused++;
    // Databases often compare text without regard to capitals, accents and extra spaces, so IDs that differ only in those count as the same.
    const same = id.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").replace(/\s+/g, " ");
    if (seen.has(same)) repeated++;
    seen.add(same);
  }
  return [
    blank && `${count(blank, "row has", "rows have")} no value`,
    repeated && `${count(repeated, "row repeats", "rows repeat")} an earlier value`,
    long && `${count(long, "value is", "values are")} longer than ${ID_MAX} characters`,
    refused && `${count(refused, "value has", "values have")} a character that REDCap does not allow in a record ID`,
  ].filter(Boolean).join(", ") || null;
}

/** For missing codes that a field cannot hold. */
const emptyCells = (name: string, cells: string[], what: string) => `"${name}": ${count(cells.length, "cell is", "cells are")} empty in REDCap, because ${what} cannot hold the missing code there (${some(cells)}).`;

type Say = (line: string, onScreen?: boolean) => void;
/** A field of the form, and its text in each row of the data. */
type Field = RedcapField & { at: (row: number) => string };

/** The field that holds a column, chosen from its values, with every change told to `say`. */
function fieldFor(v: Variable, col: Cell[], name: string, say: Say): Field {
  const label = labelText(v.label ?? "") || v.name;
  const labels = new Map(Object.entries(v.valueLabels ?? {}).map(([k, l]) => { const c = codeOf(v, k); return [c, labelText(l) || c]; }));
  const missing = new Set((v.missingCodes ?? []).map((c) => codeOf(v, c)).filter((c) => c && (v.type !== "numeric" || Number.isFinite(Number(c)))));
  /** What the codes mean, for a field without answer options. */
  const legend = (fits: (c: string) => boolean = () => true) => labelText([...new Set([...labels.keys(), ...missing])].filter(fits)
    .map((c) => `${c} = ${labels.get(c) ?? "missing"}${labels.has(c) && missing.has(c) ? " (missing)" : ""}`).join("; "));

  if (labels.size && v.type !== "date") {
    const used = [...new Set([...new Set(col)].filter((c) => c !== null && c !== "").map((c) => codeOf(v, c)))];
    const extra = used.filter((c) => !labels.has(c) && !missing.has(c));
    const answers = [...labels.keys()].filter((c) => !missing.has(c)).length;
    // A missing code that REDCap cannot hold ("N/A") leaves its cells empty, so the question keeps its answer options.
    const lost = new Set([...missing].filter((c) => !CODE.test(c)));
    const codes = [...new Set([...labels.keys(), ...used])].filter((c) => !lost.has(c));
    const lower = new Set(codes.map((c) => c.toLowerCase()));
    // On a scale (an age, a weight) a label marks a special value, unless every value has one.
    const problem = answers === 0 ? "" // only missing codes have a label
      : v.measure === "scale" && answers === 1 ? "only one value has a label"
      : extra.length > (v.measure === "scale" ? 0 : EXTRA_MAX) ? `${count(extra.length, "value has", "values have")} no label`
      : !codes.every((c) => CODE.test(c)) ? "REDCap takes only letters, digits, dots, hyphens and underscores in an answer code"
      : lower.size < codes.length ? "two answer codes differ only in capital letters" : null;
    if (problem === null) {
      // A missing code that no row has yet stays an option too.
      for (const c of missing) if (!lost.has(c) && !lower.has(c.toLowerCase())) { codes.push(c); lower.add(c.toLowerCase()); }
      // Answers first, then missing codes; within each, numbers in order and then text.
      const rank = (c: string) => (missing.has(c) ? 2 : 0) + (Number.isFinite(Number(c)) ? 0 : 1);
      codes.sort((a, b) => rank(a) - rank(b) || (Number(a) - Number(b) || 0) || (a < b ? -1 : 1));
      if (extra.length) say(`"${name}": ${count(extra.length, "value has", "values have")} no label (${some(extra)}). The answer option shows the code.`);
      const emptied = lost.size ? col.filter((c): c is string => !!c && lost.has(codeOf(v, c))) : [];
      if (emptied.length) say(emptyCells(name, emptied, "an answer option"), true);
      return {
        name, type: codes.length > RADIO_MAX ? "dropdown" : "radio", label,
        choices: redcapChoices(codes.map((c) => [c, labels.get(c) ?? (missing.has(c) ? `Missing (${c})` : c)])), at: (i) => { const c = codeOf(v, col[i]); return lost.has(c) ? "" : c; },
      };
    }
    if (problem) say(`"${name}" is a ${v.type === "numeric" ? "number" : "text"} field with its labels in the field note, because ${problem}.`);
  }

  if (v.type === "numeric") {
    const nums = col.filter((c): c is number => typeof c === "number");
    const whole = nums.length > 0 && [...nums, ...[...labels.keys(), ...missing].map(Number).filter(Number.isFinite)].every(Number.isInteger);
    let lo = v.validMin ?? -Infinity, hi = v.validMax ?? Infinity;
    if (whole) { lo = Math.ceil(lo); hi = Math.floor(hi); }
    if (lo > hi) { lo = -Infinity; hi = Infinity; }
    const outside = nums.filter((x) => x < lo || x > hi).length;
    if (outside) say(`"${name}": ${count(outside, "value is", "values are")} outside the valid range. REDCap points this out and still imports ${outside === 1 ? "it" : "them"}.`);
    return {
      name, type: "text", validation: whole ? "integer" : "number", label, note: legend(),
      min: Number.isFinite(lo) ? plainNumber(lo) : "", max: Number.isFinite(hi) ? plainNumber(hi) : "", at: (i) => codeOf(v, col[i]),
    };
  }

  if (v.type === "date") {
    // Each different value is read once: a column repeats its dates, and a dataset can have 100,000 rows.
    const read = new Map([...new Set(col)].map((c) => [c, stamp(c)])), dates = [...read.values()].filter((s) => s !== null);
    const other = col.filter((c): c is string => !!c && !read.get(c)), wrong = other.filter((c) => !missing.has(c));
    if (!wrong.length) {
      const [validation, length] = !dates.some((s) => s.time) ? ["date_ymd", 10] : dates.every((s) => s.text.endsWith(":00")) ? ["datetime_ymd", 16] : ["datetime_seconds_ymd", 19];
      const midnight = length === 10 ? 0 : col.filter((c) => read.get(c)?.time === false).length;
      const written = new Map([...read].map(([c, s]) => [c, s ? s.text.slice(0, length) : ""]));
      if (other.length) say(emptyCells(name, other, "a date field"), true);
      if (midnight) say(`"${name}": ${count(midnight, "date", "dates")} without a time got 00:00.`);
      return { name, type: "text", validation, label, note: legend((c) => !!stamp(c)), at: (i) => written.get(col[i]) ?? "" };
    }
    say(`"${name}" is a text field, because ${count(wrong.length, "value is not a date", "values are not dates")} (${some(wrong)}).`, true);
  }

  const texts = col.map((c) => String(c ?? "")), written = texts.map(phpSafe), spaced = texts.filter((c, i) => written[i] !== c).length;
  if (spaced) say(`"${name}": ${count(spaced, "value", "values")} got a space after a backslash, so that REDCap finds the end of the cell.`);
  return { name, type: texts.some((c) => c.length > NOTES_FROM || /[\r\n]/.test(c)) ? "notes" : "text", label, note: legend(), at: (i) => written[i] };
}

/** The form's name in REDCap, from the dataset's ("Malaria survey v3"): accents become plain letters, and "dataset" stands in for a name without Latin letters. */
function formName(title: string): string {
  const plain = title.normalize("NFKD").replace(/\p{M}/gu, "");
  return formId(/[a-z0-9]/i.test(plain.replace(/v\d+$/i, "")) ? plain : `dataset ${plain}`);
}

/** The files of the zip, and what the person should know straight away. `base` names the files; `title` is the dataset's own name. */
export function redcapFiles(d: Dataset, base: string, title: string): { files: Record<string, string>; notes: string[] } {
  const rows = nRows(d), form = formName(title);
  const { names, note: renamed } = safeNames(d.variables, { max: NAME_MAX, dots: false, firstUnderscore: false, lower: true, refused: refusedBy(form) }, "REDCap");
  const changes: string[] = [], onScreen: string[] = [];
  const say: Say = (line, screen) => { changes.push(line); if (screen) onScreen.push(line); };

  // REDCap's first field is the record ID. A variable with the role id is used when every row has its own value; otherwise rows are numbered.
  const ids = d.variables.flatMap((v, j) => (v.role === "id" ? [{ j, problem: idProblem(v, d.columns[j]) }] : []));
  const key = ids.find((x) => !x.problem)?.j ?? -1;
  let rowId = "record_id";
  for (let k = 1; names.includes(rowId); k++) rowId = k === 1 ? "row_id" : `row_id_${k}`;
  const idNote = key >= 0 ? `"${names[key]}" is the record ID.`
    : ids.length ? `"${names[ids[0].j]}" cannot be the record ID (${ids[0].problem}), so the rows are numbered in "${rowId}" and "${names[ids[0].j]}" is an ordinary field.`
    : `The rows are numbered in "${rowId}", because no variable has the role id. To use your own ID, set its role to id under Variables and export again.`;

  const recordId: Field = key < 0 ? { name: rowId, type: "text", label: "Record ID", at: (i) => String(i + 1) }
    : { name: names[key], type: "text", label: labelText(d.variables[key].label ?? "") || d.variables[key].name, at: (i) => codeOf(d.variables[key], d.columns[key][i]).trim() };
  const fields = [recordId, ...d.variables.flatMap((v, j) => (j === key ? [] : [fieldFor(v, d.columns[j], names[j], say)]))];
  const was = new Map(names.map((n, j) => [n, d.variables[j].name]));
  for (const f of fields) if (was.has(f.name) && was.get(f.name) !== f.name) f.annotation = `Name in ToProt: ${was.get(f.name)}`;

  const dictionary = toCsv(REDCAP_HEAD, fields.map((f) => redcapRow(form, f).map(dictionaryCell)));
  // The data are written as they are, without csvCell()'s apostrophe before text such as "=5" or "-1 day". Only REDCap reads this file, and
  // it would keep the apostrophe as part of the answer, so exact data matter more here. Against formulas, the steps say not to open the
  // file in a spreadsheet, which could also change dates and codes when it is saved.
  const data = toCsv(fields.map((f) => f.name), Array.from({ length: rows }, (_, i) => fields.map((f) => f.at(i))), (v) => csvQuote(String(v)));

  if (d.variables.some((v) => /[|<]/.test([v.label ?? "", ...Object.values(v.valueLabels ?? {})].join(" ")))) changes.push("Labels: REDCap separates answer options with | and can take < for web code, so | became /, <= became ≤, and a space follows any other <.");
  const files = { dictionary: `1 ${base} data dictionary.csv`, data: `2 ${base} data.csv`, steps: "Read me first.txt" };
  const text = steps({
    title, files, rows, fields: fields.length, megabytes: data.length / 1_000_000, ownId: key >= 0 ? names[key] : null, changes: [idNote, ...changes],
    renamed: d.variables.flatMap((v, j) => (names[j] === v.name ? [] : [`${v.name} is now ${names[j]}`])),
    coded: d.variables.some((v) => v.missingCodes?.length),
  });
  return {
    files: { [files.dictionary]: dictionary, [files.data]: data, [files.steps]: text },
    notes: [
      `Use a new, empty REDCap project, because uploading a data dictionary replaces the fields a project already has. "${files.steps}" in the zip has the steps and lists every change.`,
      idNote, ...(renamed ? [renamed] : []), ...onScreen.slice(0, 3), ...(onScreen.length > 3 ? [`${onScreen.length - 3} more like this are in "${files.steps}".`] : []),
    ],
  };
}

/** `ownId` is the variable that became the record ID, or null when the rows are numbered. */
function steps(o: { title: string; files: { dictionary: string; data: string }; rows: number; fields: number; megabytes: number; ownId: string | null; changes: string[]; renamed: string[]; coded: boolean }): string {
  const L = [
    `${o.title}: files for REDCap, made in ToProt Data Studio`, "",
    `${o.files.dictionary}`, `    The form: ${count(o.fields, "field")} with their labels and answer options.`,
    `${o.files.data}`, `    The data: ${count(o.rows, "record")}.`, "",
    "STEPS", "",
    "1. In REDCap, create a new, empty project.",
    "   Do not use a project that already has fields. Uploading a data dictionary replaces all of them.",
    "2. In the new project, go to Project Setup and open Data Dictionary.",
    "   Upload file 1, then click Commit Changes.",
    "   Warnings, for example about a name longer than 26 characters, do not stop you. Errors do.",
    ...(o.ownId ? [
      "   If you want to type your own IDs for records you add later, also disable Auto-numbering for records in",
      "   Project Setup now. REDCap may not let you do it once the project has records.",
    ] : []),
    "3. Under Applications, open Data Import Tool.",
    "   Upload file 2, with the records in rows and a comma as the delimiter. Either date format setting works.",
    "4. REDCap shows the values before it saves them. Check them, then click Import Data.",
    `5. Check that the project now has ${count(o.rows, "record")}.`, "",
    "GOOD TO KNOW", "",
    "- Do not open and save files 1 and 2 in Excel or another spreadsheet program. It can change dates,",
    "  codes and long numbers, and it can run text that starts with = as a formula.",
    ...(o.megabytes >= 0.5 ? [
      `- File 2 is large (about ${o.megabytes.toLocaleString("en-GB", { maximumFractionDigits: 1 })} MB). If REDCap cannot take it at once, choose the background import where`,
      "  your REDCap offers it, or split the file into parts that each start with the line of field names.",
    ] : []),
    ...(o.ownId ? [
      "- REDCap shows the record ID in web addresses, so it should not identify a person, as a hospital number does.",
      `  If "${o.ownId}" does, set its role to none under Variables in Data Studio and export again. The rows are then numbered.`,
    ] : []),
    "- Some institutions limit the number of records while a project is in Development, or want it moved to",
    "  Production before it holds real participants' data. Ask your REDCap administrator.",
    ...(o.coded ? [
      "- Codes for a missing answer, such as 99 for Refused, stay in the data. REDCap counts them as ordinary",
      "  values, so leave them out of its reports and averages.",
    ] : []), "",
    "WHAT CHANGED", "",
    ...o.changes.map((c) => `- ${c}`),
    ...(o.renamed.length ? [`- REDCap does not accept some names, so ${count(o.renamed.length, "variable was", "variables were")} renamed. The old name is in the field annotation.`, ...o.renamed.map((r) => `    ${r}`)] : []), "",
    "NOT IN THESE FILES", "",
    "- Measurement levels, roles, formulas and links to the protocol. Calculated variables are there as values.",
    "- Checkbox questions. A question with several answers has one field for each answer option, as in ToProt.",
  ];
  return L.join("\r\n") + "\r\n";
}
