import { describe, expect, it } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { REDCAP_HEAD } from "@/lib/builders/redcap";
import { exportDataset } from "../write";
import { plainNumber } from "../write/redcap";
import type { Cell, Dataset, Variable } from "../types";

// There is no REDCap to test against, so these tests read both files back and hold them to the rules in REDCap's published help
// (docs/DATA_STUDIO.md lists the sources): what the Data Dictionary upload and the Data Import Tool refuse must not be in the files.

/** Reads a CSV. With `php`, as PHP's fgetcsv does by default: a backslash keeps the next character, also a quotation mark, as text. */
function readCsv(text: string, php: boolean): string[][] {
  const rows: string[][] = [[]];
  const stop = (c: string | undefined) => c === undefined || c === "," || c === "\r" || c === "\n";
  let i = 0;
  while (i < text.length) {
    let cell = "";
    if (text[i] === '"') {
      for (i++; ; ) {
        if (i >= text.length) throw new Error("a cell in quotation marks never ends");
        if (php && text[i] === "\\") { cell += text.slice(i, i + 2); i += 2; }
        else if (text[i] !== '"') cell += text[i++];
        else if (text[i + 1] === '"') { cell += '"'; i += 2; }
        else { i++; break; }
      }
    }
    while (!stop(text[i])) cell += text[i++];
    rows[rows.length - 1].push(cell);
    if (text[i] === ",") { i++; continue; }
    if (text[i] === "\r") i++;
    if (text[i] === "\n") i++;
    if (i < text.length) rows.push([]);
  }
  return rows;
}

type Field = { name: string; form: string; type: string; label: string; choices: [string, string][]; note: string; validation: string; min: string; max: string; annotation: string };
type Read = { file: ReturnType<typeof exportDataset>; steps: string; notes: string; fields: Field[]; names: string[]; rows: string[][]; problems: string[] };

/** A day that exists, as YYYY-MM-DD. */
const isDay = (s: string) => { const t = Date.parse(`${s}T00:00:00Z`); return /^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(t) && new Date(t).toISOString().startsWith(s); };
const FITS: Record<string, (s: string) => boolean> = {
  "": () => true,
  integer: (s) => /^[-+]?\d+$/.test(s),
  number: (s) => /^[-+]?(\d+(\.\d+)?|\.\d+)$/.test(s),
  date_ymd: (s) => isDay(s),
  datetime_ymd: (s) => isDay(s.slice(0, 10)) && /^.{10} ([01]\d|2[0-3]):[0-5]\d$/.test(s),
  datetime_seconds_ymd: (s) => isDay(s.slice(0, 10)) && /^.{10} ([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(s),
};
const REFUSED_WORDS = ["new", "return", "continue", "case", "class", "enum", "submit", "catch", "throw", "target"];

/** Exports a dataset and reads the zip back, with everything in it that REDCap would refuse. */
function redcap(d: Dataset, base = "Malaria survey v3", php = false): Read {
  const file = exportDataset("redcap", d, base);
  const zip = Object.fromEntries(Object.entries(unzipSync(file.bytes)).map(([k, b]) => [k, strFromU8(b)]));
  const [dictionaryFile, dataFile, stepsFile] = Object.keys(zip);
  const [head, ...lines] = readCsv(zip[dictionaryFile], php), [names, ...rows] = readCsv(zip[dataFile], php);
  const problems: string[] = [];
  const bad = (ok: boolean, what: string) => { if (!ok) problems.push(what); };

  bad(JSON.stringify(head) === JSON.stringify(REDCAP_HEAD), "dictionary headings");
  const fields = lines.map((l): Field => {
    bad(l.length === 18, `${l[0]}: ${l.length} columns`);
    const choices = l[5].trim() ? l[5].split("|").map((x): [string, string] => { const k = x.indexOf(","); return [x.slice(0, k).trim(), x.slice(k + 1).trim()]; }) : [];
    return { name: l[0], form: l[1], type: l[3], label: l[4], choices, note: l[6], validation: l[7], min: l[8], max: l[9], annotation: l[17] };
  });
  const seen = new Set<string>();
  for (const f of fields) {
    const n = f.name;
    bad(/^[a-z][a-z0-9_]+$/.test(n) && n.length <= 100 && !n.includes("__") && !n.endsWith("_"), `name ${n}`);
    bad(!seen.has(n), `name ${n} twice`); seen.add(n);
    bad(!REFUSED_WORDS.includes(n) && !n.startsWith("redcap_") && n !== `${f.form}_complete` && n !== `${f.form}_timestamp`, `reserved name ${n}`);
    bad(/^[a-z][a-z0-9_]{1,49}$/.test(f.form) && f.form === fields[0].form, `form ${f.form}`);
    bad(["text", "notes", "radio", "dropdown"].includes(f.type), `${n}: type ${f.type}`);
    bad(!!f.label.trim(), `${n}: no label`);
    bad((f.choices.length > 0) === (f.type === "radio" || f.type === "dropdown"), `${n}: answer options on a ${f.type} field`);
    bad(f.choices.every(([c, l]) => /^[A-Za-z0-9._-]+$/.test(c) && !!l), `${n}: answer options ${JSON.stringify(f.choices)}`);
    bad(new Set(f.choices.map(([c]) => c.toLowerCase())).size === f.choices.length, `${n}: an answer code twice`);
    bad(f.validation in FITS && (!f.validation || f.type === "text"), `${n}: validation ${f.validation} on ${f.type}`);
    bad([f.min, f.max].every((x) => !x || (["integer", "number"].includes(f.validation) && FITS[f.validation](x))) && !(f.min && f.max && Number(f.min) > Number(f.max)), `${n}: range ${f.min} to ${f.max}`);
    bad(!/<\S/.test(f.label + f.note + f.choices.join(" ")), `${n}: < before a character in a label`);
    bad(!f.annotation.startsWith("@"), `${n}: an action tag`);
  }
  bad(fields[0].type === "text" && !fields[0].validation, "the first field is not a plain text field");
  bad(JSON.stringify(names) === JSON.stringify(fields.map((f) => f.name)), "the data do not have the dictionary's fields");
  const ids = rows.map((r) => r[0]);
  bad(ids.every((x) => !!x.trim() && x.length <= 100 && !/[+&#'\r\n]/.test(x)), "a record ID that REDCap refuses");
  bad(new Set(ids.map((x) => x.trim().toLowerCase())).size === ids.length, "a record ID twice");
  rows.forEach((r, i) => {
    bad(r.length === fields.length, `row ${i + 1}: ${r.length} cells`);
    r.forEach((x, j) => {
      const f = fields[j];
      if (!x || !f) return;
      if (f.choices.length) bad(f.choices.some(([c]) => c === x), `row ${i + 1}, ${f.name}: ${x} is not an answer option`);
      else bad(!!FITS[f.validation]?.(x), `row ${i + 1}, ${f.name}: ${x} is not ${f.validation}`);
    });
  });
  return { file, steps: zip[stepsFile], notes: file.notes.join(" "), fields, names, rows, problems };
}

const field = (r: Read, name: string) => r.fields.find((f) => f.name === name)!;
const column = (r: Read, name: string) => r.rows.map((x) => x[r.names.indexOf(name)]);
/** One variable on its own, after a numbered record ID. */
const one = (v: Partial<Variable>, col: Cell[]) => {
  const r = redcap({ variables: [{ name: "it", type: "numeric", measure: "scale", ...v }], columns: [col] });
  expect(r.problems).toEqual([]);
  return { ...r, f: r.fields[1], col: r.rows.map((x) => x[1]) };
};

const LONG = "The participant came with her sister and asked to be seen in the afternoon, because the clinic is far from home and the road is bad.";
const awkward: Dataset = { variables: [
  { name: "PID", label: "Participant", type: "string", measure: "nominal", role: "id" },
  { name: "Sex", label: "Sex, as \"recorded\"\nat the visit", type: "numeric", measure: "nominal", valueLabels: { "1": "Male", "2": "Female, or \"other\"", "9": "Not | known" }, missingCodes: [9, 88] },
  { name: "sex", label: "Âge à l'arrivée <5 ans", type: "numeric", measure: "scale", valueLabels: { "99": "Refused" }, missingCodes: [99, -9], validMin: 0, validMax: 90 },
  { name: "Visit.1", type: "date", measure: "scale", missingCodes: ["NA", "1900-01-01"], valueLabels: { "1900-01-01": "Not known" } },
  { name: "Visit_1", label: "Seen at", type: "date", measure: "scale" },
  { name: "weight", label: "Weight [kg]", type: "numeric", measure: "scale", decimals: 1 },
  { name: "class", label: "=School class", type: "string", measure: "nominal", valueLabels: { P1: "Primary 1", P2: "Primary 2" }, missingCodes: ["NA", "na"] },
  { name: "comment", label: "Comment\\", type: "string", measure: "nominal" },
  { name: "symptoms___1", label: "Symptoms: fever | chills", type: "numeric", measure: "nominal", valueLabels: { "0": "Not chosen", "1": "Chosen" } },
  { name: "symptoms___2", label: "Symptoms: cough", type: "numeric", measure: "nominal", valueLabels: { "0": "Not chosen", "1": "Chosen" } },
  { name: "empty_number", type: "numeric", measure: "scale" }, { name: "empty_text", type: "string", measure: "nominal" }, { name: "empty_date", type: "date", measure: "scale" },
  { name: "empty_answers", type: "numeric", measure: "nominal", valueLabels: { "1": "Yes", "2": "No" } },
  { name: "redcap_event_name", type: "string", measure: "nominal" }, { name: "x", type: "numeric", measure: "scale" },
], columns: [
  ["P-001", " P-002 ", "p-003", "P 004"], [1, 2, 3, 9], [4, 99, -9, 95], ["2026-01-05", "NA", null, "1900-01-01"], ["2026-01-05T08:30:00", "2026-01-06", null, "2026-01-07T23:59:59"],
  [12.5, 7, null, 0.00000015], ["P1", "P3", "NA", null], [LONG, "=1+1", "a, \"b\\\" c\\", "Zoë said:\r\n\"-1 day\", then left"], [1, 0, null, 1], [0, 0, 1, null],
  [null, null, null, null], [null, null, null, null], [null, null, null, null], [null, null, null, null], ["baseline", null, "baseline", "-2 weeks"], [1, 2, 3, 4],
] };

describe("REDCap export", () => {
  it("is one zip with a data dictionary, the data that fit it and the steps", () => {
    const r = redcap(awkward);
    expect(r.file).toMatchObject({ filename: "Malaria survey v3 REDCap.zip", mime: "application/zip" });
    expect(Object.keys(unzipSync(r.file.bytes))).toEqual(["1 Malaria survey v3 data dictionary.csv", "2 Malaria survey v3 data.csv", "Read me first.txt"]);
    expect(r.problems).toEqual([]);
    expect(r.fields[0].form).toBe("malaria_survey_v3");
    expect(r.rows).toHaveLength(4);
  });

  it("reads the same with PHP's default CSV rules, which treat a backslash in a special way", () => {
    const plain = redcap(awkward), php = redcap(awkward, undefined, true);
    expect(php.problems).toEqual([]);
    expect([php.fields, php.rows]).toEqual([plain.fields, plain.rows]);
    expect(column(plain, "comment")[2]).toBe("a, \"b\\ \" c\\ ");
    expect(plain.steps).toContain("\"comment\": 1 value got a space after a backslash");
  });

  it("gives every variable a name REDCap accepts, and says which ones changed", () => {
    const r = redcap(awkward);
    expect(r.names).toEqual(["pid", "sex", "sex_1", "visit_1", "visit_1_1", "weight", "v_class", "comment", "symptoms_1", "symptoms_2",
      "empty_number", "empty_text", "empty_date", "empty_answers", "v_redcap_event_name", "v_x"]);
    expect(r.notes).toContain("10 variables were renamed: PID → pid, Sex → sex, sex → sex_1, Visit.1 → visit_1");
    expect(r.steps).toContain("    redcap_event_name is now v_redcap_event_name\r\n    x is now v_x");
    expect(field(r, "visit_1").annotation).toBe("Name in ToProt: Visit.1");
    expect(field(r, "weight").annotation).toBe("");
  });

  it("never uses the name of the form's own status field", () => {
    const r = redcap({ variables: [{ name: "trial_v1_complete", type: "numeric", measure: "scale" }], columns: [[2]] }, "Trial v1");
    expect(r.problems).toEqual([]);
    expect(r.names).toEqual(["record_id", "v_trial_v1_complete"]);
  });

  it("names the form after the dataset", () => {
    const form = (base: string) => { const r = redcap({ variables: [], columns: [] }, base); expect(r.problems).toEqual([]); return r.fields[0].form; };
    expect(form("Données d'été v2")).toBe("donnees_d_ete_v2");
    expect(form("数据 v4")).toBe("dataset_v4");
    expect(form("2026 follow-up v1")).toBe("form_2026_follow_up_v1");
  });

  it("carries labels, answer options and what the codes mean", () => {
    const r = redcap(awkward);
    expect(field(r, "sex")).toMatchObject({ type: "radio", label: "Sex, as \"recorded\" at the visit",
      choices: [["1", "Male"], ["2", "Female, or \"other\""], ["3", "3"], ["9", "Not / known"], ["88", "Missing (88)"]] });
    expect(field(r, "sex_1")).toMatchObject({ label: "Âge à l'arrivée < 5 ans", note: "99 = Refused (missing); -9 = missing", validation: "integer", min: "0", max: "90" });
    expect(field(r, "v_class").label).toBe(" =School class"); // a space, not csvCell()'s apostrophe
    expect(field(r, "weight").label).toBe("Weight [kg]");
    expect(field(r, "visit_1").label).toBe("Visit.1"); // no label of its own
    expect(r.steps).toContain("\"sex\": 1 value has no label (3). The answer option shows the code.");
    expect(r.steps).toContain("Labels: REDCap separates answer options with |");
  });

  it("writes the data exactly, without the apostrophe other exports put before a formula", () => {
    const r = redcap(awkward);
    expect(column(r, "comment").slice(0, 2)).toEqual([LONG, "=1+1"]);
    expect(column(r, "comment")[3]).toBe("Zoë said:\r\n\"-1 day\", then left");
    expect(column(r, "v_redcap_event_name")).toEqual(["baseline", "", "baseline", "-2 weeks"]);
    expect(column(r, "sex_1")).toEqual(["4", "99", "-9", "95"]);
    expect(column(r, "weight")).toEqual(["12.5", "7", "", "0.00000015"]);
    expect(r.steps).toContain("Do not open and save files 1 and 2 in Excel");
  });

  it("keeps a question with several answers as one field for each answer", () => {
    const r = redcap(awkward);
    for (const n of ["symptoms_1", "symptoms_2"]) expect(field(r, n)).toMatchObject({ type: "radio", choices: [["0", "Not chosen"], ["1", "Chosen"]] });
    expect(column(r, "symptoms_1")).toEqual(["1", "0", "", "1"]);
  });

  describe("record ID", () => {
    const ids = (col: Cell[], v: Partial<Variable> = {}, more: Variable[] = []) =>
      redcap({ variables: [{ name: "pid", type: "string", measure: "nominal", role: "id", ...v }, ...more], columns: [col, ...more.map(() => col)] });
    it("is the variable with the role id when every row has its own value", () => {
      const r = ids([" A1", "a2 ", "A3"]);
      expect(r.problems).toEqual([]);
      expect(r.names).toEqual(["pid"]);
      expect(column(r, "pid")).toEqual(["A1", "a2", "A3"]);
      expect(r.notes).toContain("\"pid\" is the record ID.");
      expect(ids([1, 2, 10], { type: "numeric", measure: "scale" }).rows).toEqual([["1"], ["2"], ["10"]]);
    });
    it("comes first, wherever the variable stands", () => {
      const r = redcap({ variables: [{ name: "age", type: "numeric", measure: "scale" }, { name: "pid", type: "string", measure: "nominal", role: "id" }], columns: [[30, 40], ["b", "a"]] });
      expect([r.names, ...r.rows]).toEqual([["pid", "age"], ["b", "30"], ["a", "40"]]);
    });
    it.each<[string, Cell[], Partial<Variable>, string]>([
      ["repeated", ["A1", "a1 ", "B"], {}, "1 row repeats an earlier value"],
      ["the same but for accents", ["Zoe", "Zoë", "B"], {}, "1 row repeats an earlier value"],
      ["blank", ["A1", null, "  "], {}, "2 rows have no value"],
      ["a missing code", ["A1", "NA", "B"], { missingCodes: ["NA"] }, "1 row has no value"],
      ["refused by REDCap", ["A+1", "B&2", "C"], {}, "2 values have a character that REDCap does not allow in a record ID"],
      ["too long", ["A".repeat(101), "B", "C"], {}, "1 value is longer than 100 characters"],
    ])("is a row number when an ID is %s", (_, col, v, why) => {
      const r = ids(col, v);
      expect(r.problems).toEqual([]);
      expect(r.names).toEqual(["record_id", "pid"]);
      expect(column(r, "record_id")).toEqual(["1", "2", "3"]);
      expect(column(r, "pid")).toEqual(col.map((c) => c ?? "")); // still there, as it was
      expect(r.notes).toContain(`"pid" cannot be the record ID (${why}), so the rows are numbered in "record_id"`);
      expect(r.steps).toContain(why);
    });
    it("is a row number when no variable has the role, under a name that is free", () => {
      const v = (name: string): Variable => ({ name, type: "string", measure: "nominal" });
      expect(ids(["a", "b"], { role: "none" }).notes).toContain("The rows are numbered in \"record_id\", because no variable has the role id.");
      expect(ids(["a", "b"], { name: "Record_ID", role: "none" }).names).toEqual(["row_id", "record_id"]);
      expect(ids(["a", "b"], { name: "record_id", role: "none" }, [v("row.id"), v("row_id_2")]).names).toEqual(["row_id_3", "record_id", "row_id", "row_id_2"]);
    });
    it("comes with REDCap's own numbering and its web addresses explained, only when it is the person's own", () => {
      const own = ids(["A1", "A2"]).steps, numbered = ids(["A1", "A1"]).steps;
      expect(own).toMatch(/Commit Changes[^]*disable Auto-numbering for records in\r\n {3}Project Setup now\.[^]*open Data Import Tool/); // before the import
      expect(own).toContain("If \"pid\" does, set its role to none under Variables in Data Studio and export again.");
      for (const t of ["Auto-numbering", "web addresses"]) expect(numbered).not.toContain(t);
    });
    it("takes another variable with the role when the first cannot be used", () => {
      const r = redcap({ variables: ["household", "person"].map((name): Variable => ({ name, type: "string", measure: "nominal", role: "id" })), columns: [["h1", "h1"], ["p1", "p2"]] });
      expect(r.names).toEqual(["person", "household"]);
    });
  });

  describe("field types come from the values", () => {
    it.each<[string, Partial<Variable>, Cell[], Partial<Field>]>([
      ["whole numbers", {}, [1, 250000000000, null, -3], { type: "text", validation: "integer" }],
      ["decimals", {}, [1, 2.5], { type: "text", validation: "number" }],
      ["whole numbers with a decimal missing code", { missingCodes: [99.9] }, [1, 2], { type: "text", validation: "number" }],
      ["no numbers yet", {}, [null, null], { type: "text", validation: "number" }],
      ["a range on whole numbers", { validMin: 0.5, validMax: 9.5 }, [1, 9], { validation: "integer", min: "1", max: "9" }],
      ["a range with no whole number in it", { validMin: 1.2, validMax: 1.8 }, [1, 2], { validation: "integer", min: "", max: "" }],
      ["dates", { type: "date" }, ["2024-02-29", null], { type: "text", validation: "date_ymd" }],
      ["dates with times", { type: "date" }, ["2024-02-29T10:15:00", "2024-03-01T00:00"], { type: "text", validation: "datetime_ymd" }],
      ["dates with seconds", { type: "date" }, ["2024-02-29T10:15:01"], { type: "text", validation: "datetime_seconds_ymd" }],
      ["a day that does not exist", { type: "date" }, ["2024-02-29", "2023-02-29"], { type: "text", validation: "" }],
      ["parts of a second", { type: "date" }, ["2024-02-29T10:15:01.25"], { type: "text", validation: "" }],
      ["short text", { type: "string" }, ["Kampala", null], { type: "text", validation: "" }],
      ["long text", { type: "string" }, [LONG], { type: "notes", validation: "" }],
      ["text with line breaks", { type: "string" }, ["a\nb"], { type: "notes", validation: "" }],
      ["labelled codes", { measure: "nominal", valueLabels: { "1": "Yes", "0": "No" } }, [1, 0, null], { type: "radio", choices: [["0", "No"], ["1", "Yes"]] }],
      ["labelled codes on a scale, all labelled", { valueLabels: { "1": "Low", "2": "High" } }, [1, 2], { type: "radio" }],
      ["a scale with some labels", { valueLabels: { "1": "Low", "5": "High" } }, [1, 3, 5], { type: "text", validation: "integer", note: "1 = Low; 5 = High" }],
      ["a rating with some labels", { measure: "ordinal", valueLabels: { "1": "Low", "5": "High" } }, [1, 3, 5], { type: "radio", choices: [["1", "Low"], ["3", "3"], ["5", "High"]] }],
      ["an age with one special value", { valueLabels: { "98": "98 or older" } }, [98, 98], { type: "text", validation: "integer", note: "98 = 98 or older" }],
      ["labels for missing codes only", { measure: "nominal", valueLabels: { "9": "Refused" }, missingCodes: [9] }, [1, 9], { type: "text", validation: "integer", note: "9 = Refused (missing)" }],
      ["decimal and negative codes", { measure: "nominal", valueLabels: { "-1": "Loss", "1.50": "Gain" } }, [-1, 1.5], { type: "radio", choices: [["-1", "Loss"], ["1.5", "Gain"]] }],
      ["text codes", { type: "string", measure: "nominal", valueLabels: { M: "Male", F: "Female" } }, ["F", "M"], { type: "radio", choices: [["F", "Female"], ["M", "Male"]] }],
      ["text codes with spaces", { type: "string", measure: "nominal", valueLabels: { "not sure": "Not sure", yes: "Yes" } }, ["yes", "not sure"], { type: "text", validation: "", note: "not sure = Not sure; yes = Yes" }],
      ["text codes that differ in capitals", { type: "string", measure: "nominal", valueLabels: { a: "one", A: "two" } }, ["a", "A"], { type: "text", note: "A = two; a = one" }],
      ["a blank label", { measure: "nominal", valueLabels: { "1": "Yes", "2": " " } }, [1, 2], { type: "radio", choices: [["1", "Yes"], ["2", "2"]] }],
      ["labels on dates", { type: "date", valueLabels: { "1900-01-01": "Unknown" }, missingCodes: ["1900-01-01", "NA"] }, ["1900-01-01"], { validation: "date_ymd", note: "1900-01-01 = Unknown (missing)" }],
    ])("%s", (_, v, col, want) => {
      const r = one(v, col);
      if (want.note && v.type === "string") expect(r.f.note.split("; ").sort()).toEqual(want.note.split("; ").sort());
      else expect(r.f).toMatchObject(want);
      if (want.note) expect(r.f).toMatchObject({ ...want, note: r.f.note });
    });

    it("uses a drop-down list for many answers, and a number field when too many values have no label", () => {
      const labels = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [String(i + 1), `District ${i + 1}`]));
      expect(one({ measure: "nominal", valueLabels: labels }, [3, 12]).f).toMatchObject({ type: "dropdown", choices: Array.from({ length: 12 }, (_, i) => [String(i + 1), `District ${i + 1}`]) });
      const many = one({ measure: "nominal", valueLabels: { "1": "Town" } }, Array.from({ length: 25 }, (_, i) => i + 1));
      expect(many.f).toMatchObject({ type: "text", validation: "integer", note: "1 = Town" });
      expect(many.steps).toContain("\"it\" is a number field with its labels in the field note, because 24 values have no label.");
    });
  });

  describe("missing codes", () => {
    it("stay where the field can hold them", () => {
      expect(one({ missingCodes: [99] }, [34, 99])).toMatchObject({ col: ["34", "99"], f: { note: "99 = missing" } });
      expect(one({ type: "string", missingCodes: ["NA"] }, ["fine", "NA"])).toMatchObject({ col: ["fine", "NA"], f: { note: "NA = missing" } });
      expect(one({ measure: "nominal", valueLabels: { "1": "Yes", "99": "Refused" }, missingCodes: ["99", 88] }, [1, 99, 88])).toMatchObject({ col: ["1", "99", "88"], f: { choices: [["1", "Yes"], ["88", "Missing (88)"], ["99", "Refused"]] } });
      expect(one({ missingCodes: [99] }, [34, 99]).steps).toContain("Codes for a missing answer, such as 99 for Refused, stay in the data.");
    });
    it("leave an empty cell in a date field that cannot hold them, and the person is told", () => {
      const r = one({ type: "date", missingCodes: ["NA", "1900-01-01"] }, ["2024-01-05", "NA", "1900-01-01", null]);
      expect(r.col).toEqual(["2024-01-05", "", "1900-01-01", ""]);
      const told = "\"it\": 1 cell is empty in REDCap, because a date field cannot hold the missing code there (NA).";
      expect(r.notes).toContain(told);
      expect(r.steps).toContain(told);
    });
    it("leave an empty cell where they cannot be an answer code, and the question keeps its answer options", () => {
      const r = one({ type: "string", measure: "nominal", valueLabels: { M: "Male", F: "Female", "N/A": "Not asked" }, missingCodes: ["N/A", "not done", "NA"] }, ["M", "N/A", "F", "not done", "N/A"]);
      expect(r.f).toMatchObject({ type: "radio", choices: [["F", "Female"], ["M", "Male"], ["NA", "Missing (NA)"]] });
      expect(r.col).toEqual(["M", "", "F", "", ""]);
      expect(r.notes).toContain("\"it\": 3 cells are empty in REDCap, because an answer option cannot hold the missing code there (N/A, not done).");
    });
  });

  it("keeps every value of a date column that also has other text, as text", () => {
    const r = one({ type: "date" }, ["2024-01-05", "last week", "2024-01-05T10:00:00", "31 Feb"]);
    expect(r.col).toEqual(["2024-01-05", "last week", "2024-01-05T10:00:00", "31 Feb"]);
    expect(r.notes).toContain("\"it\" is a text field, because 2 values are not dates (last week, 31 Feb).");
  });

  it("gives a date without a time midnight when the column has times", () => {
    const r = one({ type: "date" }, ["2024-01-05", "2024-01-06T10:20:00"]);
    expect(r.col).toEqual(["2024-01-05 00:00", "2024-01-06 10:20"]);
    expect(r.steps).toContain("\"it\": 1 date without a time got 00:00.");
  });

  it("writes numbers without an exponent", () => {
    expect([1.5e-7, -2e-9, 1e21, -1.25e22, 0.1, 123456789012, -0].map(plainNumber)).toEqual(["0.00000015", "-0.000000002", "1000000000000000000000", "-12500000000000000000000", "0.1", "123456789012", "0"]);
    expect(one({}, [1e21]).f.validation).toBe("integer");
  });

  it("tells the person to use a new, empty project, on screen and in the steps", () => {
    const r = redcap(awkward);
    expect(r.file.notes[0]).toBe("Use a new, empty REDCap project, because uploading a data dictionary replaces the fields a project already has. \"Read me first.txt\" in the zip has the steps and lists every change.");
    expect(r.steps).toContain("1. In REDCap, create a new, empty project.\r\n   Do not use a project that already has fields. Uploading a data dictionary replaces all of them.");
    expect(r.steps).toContain("5. Check that the project now has 4 records.");
    expect(r.steps).toContain("\"sex_1\": 3 values are outside the valid range. REDCap points this out and still imports them.");
    expect(r.steps + r.notes).not.toMatch(/[—–]/);
    expect(r.steps).not.toContain("is large");
    expect(redcap({ variables: [{ name: "t", type: "string", measure: "nominal" }], columns: [Array(9).fill("x".repeat(100_000))] }).steps).toContain("File 2 is large (about 0.9 MB).");
  });

  it("keeps file names short when the dataset's name is long", () => {
    const name = `${"Baseline and follow-up of children with myopia ".repeat(3).slice(0, 118)}: v12`, r = redcap(awkward, name);
    expect(r.problems).toEqual([]);
    expect(r.file.filename).toBe("Baseline and follow-up of children with myopia Baseline and REDCap.zip");
    expect(Math.max(...Object.keys(unzipSync(r.file.bytes)).map((n) => n.length))).toBeLessThan(90);
    expect(r.steps).toContain(name);
  });

  it("shows only the first few changes on screen; the text file has them all", () => {
    const d: Dataset = { variables: Array.from({ length: 6 }, (_, i): Variable => ({ name: `visit_${i + 1}`, type: "date", measure: "scale", missingCodes: ["NA"] })), columns: Array.from({ length: 6 }, () => ["NA"]) };
    const r = redcap(d);
    expect(r.file.notes.filter((n) => n.includes("is empty in REDCap"))).toHaveLength(3);
    expect(r.notes).toContain("3 more like this are in \"Read me first.txt\".");
    expect(r.steps.match(/is empty in REDCap/g)).toHaveLength(6);
  });

  it("holds for datasets of every kind: nothing REDCap refuses, and no value lost without a word", () => {
    let seed = 20261230;
    const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const pick = <T,>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)];
    const NAMES = ["Age", "age", "a.b", "a_b", "a__b_", "_", "_1", "x", "X1", "class", "record_id", "Record.ID", "row_id", "redcap_repeat_instance", "trial_v1_complete", "q4_1", "q4.1", "Q4_1", "a_very_long_name_that_goes_on_and_on_and_on_until_it_is_64_letters", "return"];
    const TEXT = ["yes", "no", "Not sure", "a", "A", "é", "=1+1", "-5", "+x", "@me", "a,b", "a|b", "\"q\"", "tail\\", "x,\\", "\\\"", "line\nbreak", "<5", "  ", "", "NA", "2024-01-05", "P 1", "p 1", "#1"];
    const NUMBERS = [0, 1, 2, 3, 5, 9, 88, 99, -9, 1.5, 0.1, 1e-7, 1e21, 250000];
    const DATES = ["2024-01-05", "2024-02-29", "2024-01-05T10:20:00", "2024-01-05T10:20:30", "1900-01-01", "NA", "soon", "2023-02-31", ""];
    const LABELS = ["Yes", "No", "a, b", "x | y", "<5 years", "", "=2", "Ångström", "two\r\nlines", "end\\"];
    for (let k = 0; k < 400; k++) {
      const n = Math.floor(rnd() * 8), size = 1 + Math.floor(rnd() * 7);
      const variables: Variable[] = [], columns: Cell[][] = [];
      for (let j = 0; j < size; j++) {
        const type = pick(["numeric", "string", "date"] as const), pool: Cell[] = type === "numeric" ? NUMBERS : type === "string" ? TEXT : DATES;
        const few = Array.from({ length: 1 + Math.floor(rnd() * 6) }, () => pick(pool));
        const codes = () => few.filter(() => rnd() < 0.6).map(String);
        const v: Variable = { name: pick(NAMES), type, measure: type === "string" ? "nominal" : pick(["nominal", "ordinal", "scale"] as const), role: pick(["none", "none", "id"] as const) };
        if (rnd() < 0.5) v.label = pick(LABELS);
        if (rnd() < 0.6) v.valueLabels = Object.fromEntries(codes().map((c) => [c, pick(LABELS)]));
        if (rnd() < 0.4) v.missingCodes = codes().map((c) => (type === "numeric" ? Number(c) : c));
        if (type === "numeric" && rnd() < 0.3) { v.validMin = pick(NUMBERS); v.validMax = pick(NUMBERS); }
        variables.push(v);
        columns.push(Array.from({ length: n }, () => (rnd() < 0.15 ? null : pick(few))));
      }
      const d: Dataset = { variables, columns }, r = redcap(d, "Trial v1"), php = redcap(d, "Trial v1", true);
      const wrong = [...r.problems, ...php.problems];
      if (JSON.stringify([php.fields, php.rows]) !== JSON.stringify([r.fields, r.rows])) wrong.push("PHP reads it differently");
      // Every column is there, in order, with the record ID first; every value is the stored one or its change is in the text file.
      const numbered = r.names.length === size + 1;
      const idAt = numbered ? -1 : variables.findIndex((v, j) => v.role === "id" && columns[j].every((c, i) => r.rows[i][0] === (typeof c === "number" ? plainNumber(c) : String(c).trim())));
      if (!numbered && idAt < 0) wrong.push("the record ID is not the ID variable");
      [...variables.keys()].filter((j) => j !== idAt).forEach((j, k2) => columns[j].forEach((c, i) => {
        const at = k2 + 1, got = r.rows[i][at], v = variables[j], told = (what: string) => r.steps.includes(`"${r.names[at]}": `) && r.steps.includes(what);
        const ok = c === null || c === "" ? got === ""
          : typeof c === "number" ? Number(got) === c && !got.includes("e")
          : got === c ? true
          : got === "" ? v.missingCodes?.includes(c) && !(v.type === "date" ? isDay(c.slice(0, 10)) : /^[\w.-]+$/.test(c)) && told("empty in REDCap")
          : v.type === "date" ? `${got}:00:00`.slice(0, 19) === (c.length === 10 ? `${c} 00:00:00` : c.replace("T", " "))
          : got.replace(/\\ /g, "\\") === c && told("got a space after a backslash");
        if (!ok) wrong.push(`row ${i + 1}, ${v.name}: ${JSON.stringify(c)} became ${JSON.stringify(got)}`);
      }));
      if (wrong.length) expect.fail(`${wrong.join("\n")}\n${JSON.stringify(d)}`);
    }
  });
});
