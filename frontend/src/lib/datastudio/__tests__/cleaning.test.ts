import { describe, expect, it } from "vitest";
import { cleanRules, duplicateGroups, issueRows, runCheck, suggestedChecks } from "../checks";
import { bulkOps, codebookFromProtocol, labelOps } from "../codebook";
import { cleaningReport } from "../cleaning-report";
import { completeVsIncomplete, missingByGroup, missingPatterns, missingReasons } from "../missing";
import { apply, applyAll, type Operation } from "../transform";
import { runAnalysis } from "../engine/run";
import type { Dataset, Variable } from "../types";
import { responsesToDataset, skipChecks } from "@/lib/data-collection/to-dataset";
import { questionsOf } from "@/lib/data-collection/entry";

const num = (name: string, extra: Partial<Variable> = {}): Variable => ({ name, type: "numeric", measure: "scale", role: "none", ...extra });
const str = (name: string, extra: Partial<Variable> = {}): Variable => ({ name, type: "string", measure: "nominal", role: "none", ...extra });

const d: Dataset = {
  variables: [num("id", { role: "id", measure: "nominal" }), str("sex"), num("pregnant", { measure: "nominal" }), str("adm"), str("dis"), num("age", { validMin: 0, validMax: 110 }), num("income", { missingCodes: [88, 99], valueLabels: { "88": "Don't know", "99": "Refused" } })],
  columns: [
    [1, 2, 3, 3, 5],
    ["M", "F", "M", "M", "F"],
    [0, 1, 1, 1, null],
    ["2026-01-01", "2026-01-03", "2026-01-05", "2026-01-05", "2026-01-09"],
    ["2026-01-02", "2026-01-02", "2026-01-06", "2026-01-07", null],
    [30, 200, 41, 41, null],
    [100, 88, 99, 120, null],
  ],
};

describe("checks", () => {
  it("finds rows that break a rule across variables, and counts rows it cannot check", () => {
    const r = runCheck(d, { id: "a", name: "Discharge after admission", expr: "dis >= adm" });
    expect(r.failing).toEqual([1]);
    expect(r.unknown).toBe(1);
    expect(runCheck(d, { id: "b", name: "Men not pregnant", expr: 'not (sex == "M" and pregnant == 1)' }).failing).toEqual([2, 3]);
  });
  it("reads missing codes as missing and reports a bad rule instead of failing", () => {
    expect(runCheck(d, { id: "c", name: "Income known", expr: "not is_missing(income)" }).failing).toEqual([1, 2, 4]);
    expect(runCheck(d, { id: "d", name: "x", expr: "nope > 1" }).error).toMatch(/nope/);
  });
  it("suggests range and skip checks it does not already have", () => {
    const s = suggestedChecks(d, [{ child: "pregnant", parent: "sex", value: "F" }]);
    expect(s.map((r) => r.source)).toEqual(["range", "skip"]);
    expect(runCheck(d, s[0]).failing).toEqual([1]);
    expect(runCheck(d, s[1]).failing).toEqual([0, 2, 3]);
    expect(suggestedChecks(d, [], s)).toEqual([]);
  });
  it("keeps only well-formed stored rules", () => {
    expect(cleanRules([{ id: "a", expr: "x > 1" }, { name: "no id", expr: "y" }, "junk"])).toEqual([{ id: "a", name: "x > 1", expr: "x > 1", source: "user" }]);
  });
  it("lists the rows behind each issue and records that share an ID", () => {
    expect(issueRows(d, "age", "range")).toEqual([1]);
    expect(issueRows(d, "income", "missing")).toEqual([1, 2, 4]);
    expect(issueRows(d, "id", "duplicate")).toEqual([2, 3]);
    expect(issueRows(d, "adm", "future", "2026-01-04")).toEqual([2, 3, 4]);
    expect(duplicateGroups(d, "id")).toEqual([{ key: "3", rows: [2, 3], differing: ["dis", "income"] }]);
  });
});

describe("cleaning steps", () => {
  it("splits several answers in a cell into yes/no variables", () => {
    const m: Dataset = { variables: [str("sx", { valueLabels: { a: "Cough" } })], columns: [["a b", "b", null, "c a"]] };
    const r = apply(m, { op: "split_multi", name: "sx", sep: "space" }).dataset;
    expect(r.variables.map((v) => v.name)).toEqual(["sx", "sx_a", "sx_b", "sx_c"]);
    expect(r.columns[1]).toEqual([1, 0, null, 1]);
    expect(r.variables[1].label).toBe("sx: Cough");
  });
  it("fills within groups, flags every fill and leaves a group with nothing observed", () => {
    const g: Dataset = { variables: [str("site"), num("age")], columns: [["A", "A", "A", "B", "B", "C"], [10, null, 30, 50, null, null]] };
    const r = apply(g, { op: "impute", name: "age", method: "median", by: "site", flag: true });
    expect(r.dataset.columns[1]).toEqual([10, 20, 30, 50, 50, null]);
    expect(r.dataset.columns[2]).toEqual([0, 1, 0, 0, 1, 0]);
    expect(r.summary).toMatch(/1 left missing/);
    expect(() => apply(g, { op: "impute", name: "age", method: "constant", value: 1, by: "site" })).toThrow();
  });
});

describe("missing data", () => {
  it("names the reason for each missing value", () => {
    expect(missingReasons(d.variables[6], d.columns[6])).toEqual([{ reason: "Blank", count: 1 }, { reason: "Don't know", count: 1 }, { reason: "Refused", count: 1 }]);
  });
  it("finds variables missing together, missingness by group, and how rows with gaps differ", () => {
    const p = missingPatterns(d);
    expect(p.variables).toEqual(["pregnant", "dis", "age", "income"]);
    expect(p.patterns[0]).toMatchObject({ missing: [], count: 2 });
    const g = missingByGroup(d, "sex");
    expect(g.levels).toEqual(["F", "M"]);
    const inc = g.rows.find((r) => r.variable === "income")!.pct;
    expect(inc[0]).toBe(100);
    expect(inc[1]).toBeCloseTo(100 / 3);
    const c = completeVsIncomplete(d, ["income"]);
    expect(c).toMatchObject({ complete: 2, incomplete: 3 });
    expect(c.rows.map((r) => r.variable)).toContain("sex");
  });
  it("splits missing values by reason in frequency tables and Table 1", () => {
    const f = runAnalysis("frequencies", { variables: ["income"] }, d).result.tables[0];
    expect(f.rows.filter((r) => String(r[0]).startsWith("Missing")).map((r) => r[0])).toEqual(["Missing: Blank", "Missing: Don't know", "Missing: Refused"]);
    const t = runAnalysis("table1", { variables: ["income"], asCategorical: ["income"] }, d).result.tables[0];
    expect(t.rows.map((r) => String(r[0]).trim())).toEqual(expect.arrayContaining(["Missing, n", "Don't know", "Refused", "Blank"]));
  });
});

describe("codebooks", () => {
  it("adds labels, value labels and missing codes by name, keeping what a column has", () => {
    const k: Dataset = { variables: [num("grp1_smoke", { label: "grp1/smoke" }), num("age", { label: "Mine" })], columns: [[1, 2], [30, 40]] };
    const { ops, matched } = labelOps(k, [
      { names: ["smoke"], label: "Smokes", valueLabels: { "1": "Yes", "2": "No" }, missingCodes: [88] },
      { names: ["AGE"], label: "Age in years", validMin: 0, validMax: 120 },
    ]);
    expect(matched).toEqual(["grp1_smoke", "age"]);
    const r = applyAll(k, ops).dataset;
    expect(r.variables[0]).toMatchObject({ label: "Smokes", valueLabels: { "1": "Yes", "2": "No" }, missingCodes: [88] });
    expect(r.variables[1]).toMatchObject({ label: "Mine", validMin: 0, validMax: 120 });
    expect(labelOps(r, [{ names: ["age"], label: "x", validMin: 1 }]).ops).toEqual([]);
  });
  it("reads value labels from protocol variables, and sets missing codes on many variables", () => {
    expect(codebookFromProtocol([{ slug: "sex", name: "Sex", value_labels: { "1": "Male", "2": 3 } }])[0]).toEqual({ names: ["sex"], label: "Sex", valueLabels: { "1": "Male" } });
    const ops = bulkOps(d, ["age", "sex", "income"], { missingCodes: ["99"] });
    expect(ops.map((o) => (o as Extract<Operation, { op: "set_variable" }>).name)).toEqual(["age", "sex"]);
  });
});

describe("forms", () => {
  const qs = questionsOf({ rows: [
    { id: "smoke", section: "", text: "Do you smoke", type: "yesno", options: "", required: "yes", unit: "" },
    { id: "kind", section: "", text: "What do you smoke", type: "single", options: "Cigarettes; Pipe", required: "no", unit: "", showIfId: "smoke", showIfValue: "Yes" },
  ] })!;
  const yes = qs[0].choices.find(([, l]) => l === "Yes")![0], no = qs[0].choices.find(([, l]) => l === "No")![0];
  it("records Not applicable for a skipped question and suggests its skip check", () => {
    const vars = qs.map((q) => q.variable);
    const { dataset } = responsesToDataset(qs, [
      { record_number: 1, created_at: "2026-01-01T00:00:00Z", source: "team", answers: { [vars[0]]: no } },
      { record_number: 2, created_at: "2026-01-01T00:00:00Z", source: "team", answers: { [vars[0]]: yes } },
      { record_number: 3, created_at: "2026-01-01T00:00:00Z", source: "team", answers: {} },
    ]);
    const j = dataset.variables.findIndex((v) => v.name === vars[1]);
    expect(dataset.columns[j]).toEqual([97, null, null]);
    expect(dataset.variables[j].missingCodes).toContain(97);
    expect(missingReasons(dataset.variables[j], dataset.columns[j])).toEqual([{ reason: "Blank", count: 2 }, { reason: "Not applicable", count: 1 }]);
    expect(skipChecks(qs)).toEqual([{ child: vars[1], parent: vars[0], value: yes, childText: "Q2", parentText: "Q1" }]);
  });
});

describe("cleaning report", () => {
  it("describes the saved steps and the missing data in plain sentences", () => {
    const ops: Operation[] = [{ op: "filter_rows", expr: "age >= 18" }, { op: "set_cells", edits: [{ row: 0, name: "age", value: 31 }] }, { op: "compute", name: "old", expr: "age > 60" }, { op: "impute", name: "age", method: "median", by: "sex", flag: true }];
    const cur = applyAll({ variables: [str("sex"), num("age")], columns: [["M", "F", "F"], [30, null, 50]] }, [{ op: "impute", name: "age", method: "median", by: "sex", flag: true }]).dataset;
    const text = cleaningReport([
      { version_no: 2, change_description: "Cleaned", n_rows: 3, n_cols: 3, operations: ops },
      { version_no: 1, change_description: "Imported from survey.csv", n_rows: 4, n_cols: 2, operations: [] },
    ], cur, { datasetName: "Survey" });
    expect(text[0]).toMatch(/first saved with 4 rows and 2 variables \(imported from survey\.csv\)/);
    expect(text[1]).toMatch(/kept only rows where age >= 18, leaving 3 rows \(1 row fewer/);
    expect(text[2]).toMatch(/1 value corrected by hand and new variables derived: old/);
    expect(text[3]).toMatch(/1 missing value in age were filled with the median within each sex group/);
    expect(text[4]).toMatch(/3 rows \(100%\) have no missing value/);
  });
});
