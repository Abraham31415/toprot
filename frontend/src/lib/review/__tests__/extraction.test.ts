import { describe, expect, it } from "vitest";
import { addTemplate, cleanFields, cleanValues, effectFromCi, extractionCsvRows, extractionDataset, filledCount, keyFor, TEMPLATES, type ExtractionField } from "../extraction";
import { binaryEffect, metaAnalysis } from "@/lib/datastudio/engine/meta";

describe("form fields", () => {
  it("cleans names, types and choices", () => {
    const r = cleanFields([{ label: " Sample size ", type: "integer" }, { label: "Design", type: "choice", options: ["RCT", "Cohort", "RCT", ""] }, { label: "Notes", type: "weird" }]);
    expect(r).toEqual({ ok: true, fields: [
      { key: "sample_size", label: "Sample size", type: "integer" },
      { key: "design", label: "Design", type: "choice", options: ["RCT", "Cohort"] },
      { key: "notes", label: "Notes", type: "text" },
    ] });
  });
  it("refuses duplicate or reserved column names, a choice with one option and a nameless field", () => {
    expect(cleanFields([{ label: "A", key: "x" }, { label: "B", key: "x" }])).toMatchObject({ ok: false, error: expect.stringMatching(/Two fields/) });
    expect(cleanFields([{ label: "Study", key: "study" }])).toMatchObject({ ok: false, error: expect.stringMatching(/used by the dataset/) });
    expect(cleanFields([{ label: "C", type: "choice", options: ["only"] }])).toMatchObject({ ok: false, error: expect.stringMatching(/two choices/) });
    expect(cleanFields([{ label: " " }])).toMatchObject({ ok: false, error: "Field 1 needs a name." });
  });
  it("makes unique keys and adds templates without repeating columns", () => {
    expect(keyFor("Sample size", ["sample_size"])).toBe("sample_size_2");
    expect(keyFor("Study", [])).toBe("study_2");
    const once = addTemplate([], "binary");
    expect(once.added).toBe(7);
    const twice = addTemplate(once.fields, "continuous");
    // outcome, group1, n1, group2 and n2 are already there.
    expect(twice).toMatchObject({ added: 4, skipped: 5 });
    expect(new Set(twice.fields.map((x) => x.key)).size).toBe(twice.fields.length);
  });
  it("has templates whose fields all pass the form's own checks", () => {
    for (const t of TEMPLATES) expect(cleanFields(t.fields)).toEqual({ ok: true, fields: t.fields });
  });
});

describe("values", () => {
  const fields: ExtractionField[] = [
    { key: "n", label: "N", type: "integer" }, { key: "m", label: "Mean", type: "number" }, { key: "d", label: "Design", type: "choice", options: ["RCT", "Cohort"] },
    { key: "yn", label: "Blinded", type: "yes_no" }, { key: "t", label: "Notes", type: "text" },
  ];
  it("keeps numbers as numbers and drops blanks and unknown keys", () => {
    expect(cleanValues(fields, { n: "12", m: "3,5", d: "RCT", yn: "Yes", t: "  hi ", extra: "x", blank: "" })).toEqual({ ok: true, values: { n: 12, m: 3.5, d: "RCT", yn: "yes", t: "hi" } });
    expect(filledCount(fields, { n: 1, t: "" })).toBe(1);
  });
  it("refuses a non-number, a fraction in a whole-number field and an unknown choice", () => {
    expect(cleanValues(fields, { n: "abc" })).toMatchObject({ ok: false });
    expect(cleanValues(fields, { n: "1.5" })).toMatchObject({ ok: false, error: expect.stringMatching(/whole number/) });
    expect(cleanValues(fields, { d: "Case report" })).toMatchObject({ ok: false });
  });
});

describe("effect from a 95% CI", () => {
  it("logs a ratio and gives the standard error from the interval", () => {
    const e = effectFromCi("Odds ratio", 2, 1, 4)!;
    expect(e.yi).toBeCloseTo(Math.log(2), 12);
    expect(e.se).toBeCloseTo((Math.log(4) - Math.log(1)) / (2 * 1.959963984540054), 12);
  });
  it("keeps a difference on its own scale", () => {
    expect(effectFromCi("Mean difference", 1, -1, 3)).toEqual({ yi: 1, se: 4 / (2 * 1.959963984540054) });
  });
  it("gives nothing for impossible numbers", () => {
    expect(effectFromCi("Risk ratio", 1, 0, 2)).toBeNull();
    expect(effectFromCi("Risk ratio", 1, 2, 1.5)).toBeNull();
    expect(effectFromCi("Risk ratio", 5, 1, 2)).toBeNull();
    expect(effectFromCi(null, 1, 0, 2)).toBeNull();
  });
});

describe("dataset", () => {
  it("has one row per study with typed columns, and yi and se_yi for the effect template", () => {
    const fields = addTemplate(addTemplate([], "characteristics").fields, "effect").fields;
    const d = extractionDataset(fields, [
      { label: "Okello 2020", year: 2020, values: { sample_size: 120, measure: "Odds ratio", effect: 2, ci_lower: 1, ci_upper: 4, design: "Cohort" } },
      { label: "Namuli 2022", year: 2022, values: { sample_size: 80 } },
    ]);
    const col = (n: string) => d.columns[d.variables.findIndex((v) => v.name === n)];
    expect(d.variables.slice(0, 2).map((v) => v.name)).toEqual(["study", "year"]);
    expect(col("study")).toEqual(["Okello 2020", "Namuli 2022"]);
    expect(col("sample_size")).toEqual([120, 80]);
    expect(col("design")).toEqual(["Cohort", null]);
    expect(col("yi")[0]).toBeCloseTo(Math.log(2), 12);
    expect(col("yi")[1]).toBeNull();
    expect(d.variables.find((v) => v.name === "sample_size")).toMatchObject({ type: "numeric", decimals: 0 });
    expect(d.columns.every((c) => c.length === 2)).toBe(true);
  });
  it("feeds the meta-analysis engine directly from two-group counts", () => {
    const fields = addTemplate([], "binary").fields;
    const studies = [
      { label: "A 2019", year: 2019, values: { e1: 10, n1: 50, e2: 5, n2: 50 } },
      { label: "B 2021", year: 2021, values: { e1: 20, n1: 100, e2: 12, n2: 100 } },
    ];
    const d = extractionDataset(fields, studies);
    const col = (n: string) => d.columns[d.variables.findIndex((v) => v.name === n)] as number[];
    const effects = col("e1").map((_, i) => binaryEffect("OR", col("e1")[i], col("n1")[i] - col("e1")[i], col("e2")[i], col("n2")[i] - col("e2")[i]));
    const fit = metaAnalysis(effects, "EE");
    expect(fit.k).toBe(2);
    expect(Number.isFinite(fit.est)).toBe(true);
  });
  it("writes CSV rows in form order", () => {
    const fields: ExtractionField[] = [{ key: "n", label: "N", type: "integer" }];
    expect(extractionCsvRows(fields, [{ label: "A 2019", year: null, values: { n: 3 } }])).toEqual({ header: ["Study", "Year", "N"], rows: [["A 2019", "", "3"]] });
  });
});
