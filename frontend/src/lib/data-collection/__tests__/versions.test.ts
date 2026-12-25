import { describe, expect, it } from "vitest";
import type { QRow } from "@/lib/builders/questionnaire";
import { questionsOf, toRecord } from "../entry";
import { responsesToDataset } from "../to-dataset";
import { alignResponses, linksToMove, movedKeys, versionKeyMap } from "../versions";

const row = (r: Partial<QRow> & { id: string; text: string; type: string }): QRow => ({ section: "", options: "", required: "no", unit: "", ...r });

// Version 1, then version 2: the first question replaced by another with the same wording, a wording fix, a changed option set, a changed type.
const v1Rows: QRow[] = [
  row({ id: "q_gone", text: "Pets", type: "text" }),
  row({ id: "q_smoke", text: "Do you smoke", type: "yesno" }),
  row({ id: "q_sym", text: "Symptoms", type: "multi", options: "Cough; Fever", other: "yes" }),
  row({ id: "q_sex", text: "Sex", type: "single", options: "Male; Female" }),
  row({ id: "q_age", text: "Age", type: "integer", unit: "years" }),
];
const v2Rows: QRow[] = [
  row({ id: "q_new", text: "Pets", type: "text" }),
  row({ id: "q_smoke", text: "Do you currently smoke", type: "yesno" }),
  row({ id: "q_sym", text: "Symptoms today", type: "multi", options: "Cough; Fever", other: "yes" }),
  row({ id: "q_sex", text: "Sex", type: "single", options: "Male; Female; Intersex" }),
  row({ id: "q_age", text: "Age", type: "text" }),
];
const v1 = questionsOf({ rows: v1Rows })!;
const v2 = questionsOf({ rows: v2Rows })!;
const by = (qs: typeof v1, id: string) => qs.find((q) => q.id === id)!;

describe("questionnaire versions", () => {
  it("names columns by number and wording, so v2 renames some and reuses others for other questions", () => {
    expect(by(v1, "q_smoke").variable).not.toBe(by(v2, "q_smoke").variable);
    expect(by(v2, "q_new").variable).toBe(by(v1, "q_gone").variable);
    expect(by(v2, "q_sex").variable).toBe(by(v1, "q_sex").variable);
  });

  it("maps a question to the same column when only its wording or number changed, including multi options and Other", () => {
    const m = versionKeyMap(v1, v2);
    const s1 = by(v1, "q_smoke").variable, s2 = by(v2, "q_smoke").variable;
    expect(m.get(s1)).toBe(s2);
    const y1 = by(v1, "q_sym").variable, y2 = by(v2, "q_sym").variable;
    expect(m.get(`${y1}_1`)).toBe(`${y2}_1`);
    expect(m.get(`${y1}_2`)).toBe(`${y2}_2`);
    expect(m.get(`${y1}_96`)).toBe(`${y2}_96`);
    expect(m.get(`${y1}_other`)).toBe(`${y2}_other`);
  });

  it("keeps an earlier-version column when the options, type or unit changed, or the question was removed", () => {
    const m = versionKeyMap(v1, v2);
    expect(m.get(by(v1, "q_sex").variable)).toBeNull();
    expect(m.get(by(v1, "q_age").variable)).toBeNull();
    expect(m.get(by(v1, "q_gone").variable)).toBeNull();
    const kg = questionsOf({ rows: [row({ id: "w", text: "Weight", type: "number", unit: "kg" })] })!;
    const lb = questionsOf({ rows: [row({ id: "w", text: "Weight", type: "number", unit: "lb" })] })!;
    expect(versionKeyMap(kg, lb).get(kg[0].variable)).toBeNull();
    const relabel = questionsOf({ rows: [row({ id: "q_sex", text: "Sex", type: "single", options: "Female; Male" })] })!;
    expect(versionKeyMap(v1, relabel).get(by(v1, "q_sex").variable)).toBeNull();
  });

  it("does not match position-made ids (r1, r2) to a different question of the same type", () => {
    const a = questionsOf({ rows: [row({ id: "r1", text: "Is the patient diabetic", type: "yesno" })] })!;
    const fixed = questionsOf({ rows: [row({ id: "r1", text: "Is the patient diabetic now", type: "yesno" })] })!;
    const other = questionsOf({ rows: [row({ id: "r1", text: "Any history of hypertension", type: "yesno" })] })!;
    expect(versionKeyMap(a, fixed).get(a[0].variable)).toBe(fixed[0].variable);
    expect(versionKeyMap(a, other).get(a[0].variable)).toBeNull();
  });

  it("builds one dataset where wording fixes share a column and changed questions keep their own", () => {
    const old = { record_number: 1, created_at: "2026-12-01T09:00:00Z", source: "team", questionnaire_version_id: "v1",
      answers: toRecord(v1, { q_smoke: "1", q_sym: ["2", "96"], q_sex: "2", q_age: "40", q_gone: "cat" }, { q_sym: "Rash" }) };
    const now = { record_number: 2, created_at: "2026-12-02T09:00:00Z", source: "team", questionnaire_version_id: "v2",
      answers: toRecord(v2, { q_new: "dog", q_smoke: "0", q_sym: ["1"], q_sex: "3", q_age: "forty" }, {}) };
    const before = responsesToDataset(v2, [old, now]);
    expect(before.extraColumns.length).toBeGreaterThan(0);

    const aligned = alignResponses(v2, "v2", new Map([["v1", { questions: v1, number: 1 }]]), [old, now]);
    const { dataset, extraColumns } = responsesToDataset(v2, aligned);
    const col = (name: string) => dataset.columns[dataset.variables.findIndex((v) => v.name === name)];
    const s = by(v2, "q_smoke").variable, y = by(v2, "q_sym").variable;
    expect(col(s)).toEqual([1, 0]);
    expect(col(`${y}_1`)).toEqual([0, 1]);
    expect(col(`${y}_2`)).toEqual([1, 0]);
    expect(col(`${y}_other`)).toEqual(["Rash", null]);
    // Sex gained an option and age changed type: version 1's answers stay apart, in columns of their own even though the names match.
    const sex = by(v2, "q_sex").variable, age = by(v2, "q_age").variable;
    expect(col(sex)).toEqual([null, 3]);
    expect(col(`${sex}_v1`)).toEqual(["2", null]);
    expect(col(age)).toEqual([null, "forty"]);
    expect(col(`${age}_v1`)).toEqual(["40", null]);
    // The removed question's column name is now another question's: its answer gets a column of its own, not the new question's.
    const pets = by(v2, "q_new").variable;
    expect(col(pets)).toEqual([null, "dog"]);
    expect(col(`${pets}_v1`)).toEqual(["cat", null]);
    expect(extraColumns).toEqual([`${age}_v1`, `${pets}_v1`, `${sex}_v1`].sort());
  });

  it("leaves responses of the current version, or of a version it cannot read, as they are", () => {
    const r = { record_number: 1, created_at: "2026-12-01T09:00:00Z", source: "team", questionnaire_version_id: "v9", answers: { x: "1" } };
    const n = { ...r, questionnaire_version_id: null };
    expect(alignResponses(v2, "v2", new Map(), [r, n])).toEqual([r, n]);
  });

  it("moves protocol links from a merged earlier-version column to the current column", () => {
    const moved = movedKeys(v2, [{ questions: v1, number: 1 }]);
    const s1 = by(v1, "q_smoke").variable, s2 = by(v2, "q_smoke").variable;
    expect(moved.get(s1)).toBe(s2);
    expect(moved.has(by(v1, "q_sex").variable)).toBe(false);
    const links = [{ slug: "smoking", column: s1 }, { slug: "sex", column: by(v1, "q_sex").variable }, { slug: "kept", column: s1 }];
    expect(linksToMove(links.slice(0, 2), moved, new Set([s2, by(v2, "q_sex").variable]))).toEqual([{ slug: "smoking", column: s2 }]);
    // A link whose column is still in the dataset (for example a cleaning step made it again) is left alone.
    expect(linksToMove(links.slice(2), moved, new Set([s1, s2]))).toEqual([]);
  });
});
