import { describe, expect, it } from "vitest";
import { apply } from "../../transform";
import { nRows, type Dataset } from "../../types";
import { build, eyeDrafts, type Draft } from "../build";
import { describeColumns, rowUnit } from "../columns";
import { eyePairs, higherIsWorse } from "../eyes";
import { compareProtocol, dateOrderChecks, findings, ruleChecks } from "../rules";
import { fillFor, rulesTask, TASKS } from "../tasks";
import { clinic, column, table } from "./made-up";

const ok = (d: Dataset, x: Draft) => { const r = build(d, x); if (!r.ok) throw new Error(r.error); return { ...r.built, cells: column(apply(d, r.built.op).dataset, r.built.names[0]) }; };
const no = (d: Dataset, x: Draft) => { const r = build(d, x); return r.ok ? "made" : r.error; };
const any = (over: object = {}): Draft => ({ kind: "any", name: "risk", label: "Any", parts: [{ column: "diabetes" }, { column: "hypertension" }, { column: "hiv" }], blank: "unknown", ...over }) as Draft;

describe("what a column holds", () => {
  it("reads yes and no however they are written, and keeps private columns apart", () => {
    const k = Object.fromEntries(describeColumns(clinic()).map((c) => [c.name, c.kind]));
    expect(k).toMatchObject({ study_id: "private", patient_name: "private", date_of_birth: "private", phone: "private", comments: "private", diabetes: "yesno", hypertension: "yesno", hiv: "yesno", age: "number", va_re: "acuity", occupation: "category", grade: "category" });
  });
  it("does not guess which of 1 and 2 means yes", () => {
    expect(describeColumns(table({ smoker: { cells: [1, 2, 2, 1] } }))[0].kind).toBe("two_codes");
    expect(describeColumns(table({ sex: { v: { valueLabels: { "0": "Female", "1": "Male" } }, cells: [0, 1, 1, 0] } }))[0].kind).toBe("category");
  });
  it("says patients, eyes or rows", () => {
    expect(rowUnit(clinic()).many).toBe("patients");
    const eyes = table({ patient_id: { v: { role: "id" }, cells: ["a", "a", "b", "b"] }, eye: { cells: ["RE", "LE", "RE", "LE"] } });
    expect(rowUnit(eyes)).toMatchObject({ many: "eyes", eyeRows: { eye: "eye", id: "patient_id" } });
    expect(rowUnit(table({ patient_id: { v: { role: "id" }, cells: ["a", "a", "b"] } })).many).toBe("rows");
  });
});

describe("any of these", () => {
  it("is yes with one yes, no when all are no, and not known when a blank could change it", () => {
    const b = ok(clinic(), any());
    expect(b.cells).toEqual([1, 1, 0, null, null, null]);
    expect(b.counts).toEqual([{ label: "No", n: 1 }, { label: "Yes", n: 2 }, { label: "Not known", n: 3 }]);
    expect(b.parts!.map((p) => p.n)).toEqual([1, 1, 1]);
  });
  it("counts a blank as no only when the person says so, and names rows with nothing filled in", () => {
    const b = ok(clinic(), any({ blank: "no" }));
    expect(b.cells).toEqual([1, 1, 0, 0, 0, 0]);
    expect(b.warnings[0]).toBe("1 patient has nothing filled in for any of these. They count as no.");
  });
  it("asks what a blank means, and does not ask when there is none", () => {
    expect(build(clinic(), any({ blank: null }))).toMatchObject({ ok: false, ask: "blank" });
    expect(build(table({ a: { cells: [1, 0] }, b: { cells: [0, 0] } }), { kind: "any", name: "x", label: "", parts: [{ column: "a" }, { column: "b" }], blank: null }).ok).toBe(true);
  });
  it("keeps 'not examined' as not known, even when a blank means no", () => {
    const d = table({ a: { cells: ["Yes", "No", "Not examined", null] }, b: { cells: ["No", "No", "No", "No"] } });
    const parts = [{ column: "a" }, { column: "b" }];
    expect(ok(d, { kind: "any", name: "x", label: "", parts, blank: "no" }).cells).toEqual([1, 0, null, 0]);
    expect(ok(d, { kind: "any", name: "x", label: "", parts, blank: "unknown" }).cells).toEqual([1, 0, null, null]);
  });
  it("refuses columns that are not there, are not yes/no, or a name already used", () => {
    expect(no(clinic(), any({ parts: [{ column: "asthma" }, { column: "hiv" }] }))).toContain('no column called "asthma"');
    expect(no(clinic(), any({ parts: [{ column: "age" }, { column: "hiv" }] }))).toContain("not a yes/no column");
    expect(no(clinic(), any({ name: "AGE" }))).toContain("already a column");
  });
  it("never changes the data it was given", () => {
    const d = clinic(), before = JSON.stringify(d);
    ok(d, any({ blank: "no" }));
    expect(JSON.stringify(d)).toBe(before);
  });
});

describe("composite outcome and how many", () => {
  it("joins yes/no columns with a condition on a measurement, and says how many each part brings", () => {
    const b = ok(clinic(), { kind: "composite", name: "outcome", label: "", parts: [{ column: "diabetes" }, { expr: "iop_re >= 22", label: "High pressure" }], blank: "unknown" });
    expect(b.cells).toEqual([1, 1, 0, null, 1, null]);
    expect(b.parts).toMatchObject([{ n: 1, note: "2 blank or not known" }, { label: "High pressure", n: 2 }]);
  });
  it("counts, and leaves the count blank when a blank would make it too low", () => {
    const parts = [{ column: "diabetes" }, { column: "hypertension" }, { column: "hiv" }];
    expect(ok(clinic(), { kind: "count", name: "n", label: "", parts, blank: "unknown" }).cells).toEqual([2, 1, 0, null, null, null]);
    expect(ok(clinic(), { kind: "count", name: "n", label: "", parts, blank: "no" }).cells).toEqual([2, 1, 0, 0, 0, 0]);
  });
});

describe("right and left eye columns", () => {
  const pairs = (names: string[]) => eyePairs(table(Object.fromEntries(names.map((n) => [n, { cells: [1, 0, 1] }])))).map((p) => `${p.right}+${p.left}`);
  it("finds pairs written in the usual ways", () => {
    expect(pairs(["iop_re", "iop_le"])).toEqual(["iop_re+iop_le"]);
    expect(pairs(["OS_cataract", "OD_cataract"])).toEqual(["OD_cataract+OS_cataract"]);
    expect(pairs(["right_cat", "left_cat", "catR", "catL", "glaucomaRE", "glaucomaLE"])).toEqual(["right_cat+left_cat", "catR+catL", "glaucomaRE+glaucomaLE"]);
    const d = table({ q1: { v: { label: "Cataract (right eye)" }, cells: [1, 0] }, q2: { v: { label: "Cataract (left eye)" }, cells: [1, 0] } });
    expect(eyePairs(d)).toMatchObject([{ label: "Cataract", right: "q1", left: "q2" }]);
  });
  it("leaves other things alone", () => {
    expect(pairs(["right_ear", "left_ear", "iop_re", "score_le", "r_squared", "age"])).toEqual([]);
  });
  it("either eye is not known when one eye is no and the other blank; worse eye needs both", () => {
    const d = clinic(), ps = eyePairs(d);
    expect(ps.map((p) => [p.label, p.kind])).toEqual([["Cataract", "yesno"], ["IOP", "number"], ["Va", "acuity"]]);
    const out = Object.fromEntries(eyeDrafts(d, ps, ["either", "both", "which", "worse", "better"]).map((x) => [x.name, ok(d, x).cells]));
    expect(out).toEqual({
      cataract_either: [1, 0, null, 1, 1, null], cataract_both: [0, 0, 0, null, null, null], cataract_which_eye: [1, 0, null, null, null, null],
      iop_worse: [18, 22, 16, null, null, 19.5], iop_better: [14.5, 20, 16, null, null, 18],
    });
  });
  it("asks which way is worse when that is not settled", () => {
    const d = table({ score_re: { v: { measure: "scale" }, cells: [1.5, 2.5] }, score_le: { v: { measure: "scale" }, cells: [2.5, 1.5] } }), ps = eyePairs(d);
    expect(higherIsWorse(ps[0])).toBeNull();
    expect(eyeDrafts(d, ps, ["worse"])).toEqual([]);
    expect(ok(d, eyeDrafts(d, ps, ["worse"], { score: false })[0]).cells).toEqual([1.5, 1.5]);
  });
});

describe("merging and grouping", () => {
  it("takes the first that is filled and lists rows that disagree", () => {
    const d = table({ w1: { v: { measure: "scale" }, cells: [50, null, 60, null] }, w2: { v: { measure: "scale" }, cells: [50, 55, 61, null] } });
    const b = ok(d, { kind: "first", name: "weight", label: "", columns: ["w1", "w2"] });
    expect(b.cells).toEqual([50, 55, 60, null]);
    expect(b.rows!.rows).toEqual([2]);
    expect(b.parts!.map((p) => p.n)).toEqual([2, 1]);
  });
  it("will not merge codes that mean different things", () => {
    const d = table({ a: { v: { valueLabels: { "1": "Male", "2": "Female" } }, cells: [1, 2] }, b: { v: { valueLabels: { "1": "Female", "2": "Male" } }, cells: [1, 2] } });
    expect(no(d, { kind: "first", name: "sex", label: "", columns: ["a", "b"] })).toContain('1 means "Male" in a and "Female" in b');
  });
  const group = (source: string, groups: { label: string; values: string[] }[], ordered = false): Draft => ({ kind: "group", name: "g", label: "", source, groups, ordered });
  it("groups answers, keeps the ones left out under their own name, and puts Other last", () => {
    const b = ok(clinic(), group("occupation", [{ label: "Other", values: ["Nurse", "Teacher"] }]));
    expect(b.counts).toEqual([{ label: "Farmer", n: 3 }, { label: "Other", n: 3 }]);
    expect(b.cells).toEqual([1, 1, 2, 2, 1, 2]);
  });
  it("joins only neighbours on an ordered scale, and refuses invented answers", () => {
    expect(ok(clinic(), group("grade", [{ label: "Severe or worse", values: ["3", "4"] }], true)).counts.map((c) => c.label)).toEqual(["Mild", "Moderate", "Severe or worse"]);
    expect(no(clinic(), group("grade", [{ label: "Odd", values: ["1", "3"] }], true))).toContain("not next to each other");
    expect(no(clinic(), group("occupation", [{ label: "Health", values: ["Nurse", "Doctor"] }]))).toContain('"Doctor" is not an answer');
  });
});

describe("what fixed rules find", () => {
  const dates = table({
    admission_date: { v: { type: "date" }, cells: ["2026-01-05", "2026-01-09", null] }, surgery_date: { v: { type: "date" }, cells: ["2026-01-06", "2026-01-08", "2026-01-02"] },
  });
  it("checks dates in order, and a blank date never fails", () => {
    expect(dateOrderChecks(dates).map((r) => r.expr)).toEqual(["days_between(admission_date, surgery_date) >= 0"]);
    expect(ruleChecks(dates, [], [])[0]).toMatchObject({ failing: [1], unknown: 1 });
    expect(ruleChecks(dates, [], dateOrderChecks(dates))).toEqual([]);
  });
  it("lists at most three, and never a private column's name", () => {
    const f = findings({ dataset: clinic(), skips: [], saved: [] }, (t, c) => fillFor(t, clinic(), [], c));
    expect(f.length).toBeGreaterThan(0); expect(f.length).toBeLessThanOrEqual(3);
    expect(f[0]).toMatchObject({ task: "eyes", text: "2 things are recorded for the right and the left eye, such as Cataract. Combine them." });
    expect(findings({ dataset: { variables: [], columns: [] }, skips: [], saved: [] }, () => "")).toEqual([]);
  });
  it("compares with the protocol", () => {
    const v = (slug: string, name: string, type: string) => ({ slug, name, type, role: "outcome" });
    const m = compareProtocol(clinic(), [v("age", "Age", "continuous"), v("hiv", "HIV", "continuous"), v("bmi", "BMI", "continuous")], [], {});
    expect(m.found.map((f) => [f.column, !!f.note])).toEqual([["age", false], ["hiv", true]]);
    expect(m.missing.map((x) => x.variable.name)).toEqual(["BMI"]);
  });
  it("answers eye and protocol requests without AI, and leaves the rest", () => {
    const d = clinic();
    for (const t of ["Combine the right and left eye columns", "cataract in either eye", "the worse eye for IOP"]) expect(rulesTask(t, d)).toBe("eyes");
    expect(rulesTask("Compare this dataset with my protocol's variables", d)).toBe("protocol");
    for (const t of ["worse eye pressure above 21", "any eye disease", "diabetes or hypertension"]) expect(rulesTask(t, d)).toBeNull();
    for (const t of TASKS) expect(fillFor(t.id, d).length).toBeGreaterThan(5);
  });
  it("keeps the number of rows", () => expect(nRows(clinic())).toBe(6));
});
