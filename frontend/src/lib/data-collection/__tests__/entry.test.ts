import { describe, expect, it } from "vitest";
import type { QRow } from "@/lib/builders/questionnaire";
import { entryProblem, fromRecord, questionsOf, toRecord } from "../entry";

const rows: QRow[] = [
  { id: "smoke", section: "", text: "Do you smoke", type: "yesno", options: "", required: "yes", unit: "" },
  { id: "packs", section: "", text: "Packs a day", type: "integer", options: "", required: "yes", unit: "packs", min: "1", max: "10", showIfId: "smoke", showIfValue: "Yes" },
  { id: "sym", section: "", text: "Symptoms", type: "multi", options: "Cough; Fever", required: "no", unit: "", other: "yes" },
  { id: "where", section: "", text: "Location", type: "gps", options: "", required: "yes", unit: "" },
];
const qs = questionsOf({ v: 1, title: "T", language: "", rows })!;
const [smoke, packs, sym] = qs;

describe("web data entry", () => {
  it("rebuilds the questions from a saved version, and refuses a broken one", () => {
    expect(qs).toHaveLength(4);
    expect(questionsOf({ rows: "x" })).toBeNull();
  });

  it("checks only the questions asked, with the builder's own rules", () => {
    expect(entryProblem(qs, {}, {})).toMatchObject({ questionId: "smoke", n: 1 });
    expect(entryProblem(qs, { smoke: "0" }, {})).toBeNull();
    expect(entryProblem(qs, { smoke: "1", packs: "40" }, {})).toMatchObject({ questionId: "packs", message: "Enter a value from 1 to 10." });
  });

  it("stores values by variable name, one 0/1 column per option, and leaves skipped questions out", () => {
    const rec = toRecord(qs, { smoke: "0", packs: "3", sym: ["2", "96"] }, { sym: " dizzy " });
    expect(rec).toEqual({ [smoke.variable]: "0", [`${sym.variable}_1`]: "0", [`${sym.variable}_2`]: "1", [`${sym.variable}_96`]: "1", [`${sym.variable}_other`]: "dizzy" });
    expect(Object.keys(rec)).not.toContain(packs.variable);
    expect(toRecord(qs, { smoke: "7" }, {})).toEqual({});
  });

  it("reads a stored record back into answers for editing", () => {
    const rec = toRecord(qs, { smoke: "1", packs: "3", sym: ["1"] }, {});
    expect(fromRecord(qs, rec)).toEqual({ answers: { smoke: "1", packs: "3", sym: ["1"] }, others: {} });
  });
});

describe("checking stored responses", () => {
  it("lists every problem, with its question number", async () => {
    const { recordProblems } = await import("../entry");
    expect(recordProblems(qs, {})).toEqual(["Question 1: This question needs an answer."]);
    expect(recordProblems(qs, { [smoke.variable]: "1", [packs.variable]: "99" })).toEqual(["Question 2: Enter a value from 1 to 10."]);
  });
});
