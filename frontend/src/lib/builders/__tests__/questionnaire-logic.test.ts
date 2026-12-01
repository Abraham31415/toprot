import { describe, expect, it } from "vitest";
import { buildQuestionnaire, codebookCsv, questionnaireText, xlsform, type QRow } from "../instruments";
import { INSTRUMENT_BUILDERS } from "../../tools/builders-instruments";

const Q = (o: Partial<QRow> = {}): QRow => ({ section: "", text: "What is your age", type: "number", options: "", required: "yes", unit: "years", ...o });
const TAB = String.fromCharCode(9);
const rows = (t: string) => t.split("\n").map((l) => l.split(TAB));

const form = [
  Q({ section: "About you" }),
  Q({ section: "Health", text: "Have you had diarrhoea in the past two weeks", type: "yesno", unit: "" }),
  Q({ section: "Health", text: "How many days did it last", unit: "days", showIf: "2 = yes" }),
  Q({ section: "Health", text: "Which symptoms did you have", type: "multi", options: "Fever; Vomiting", unit: "", required: "no" }),
  Q({ section: "Health", text: "Did you see a health worker for the vomiting", type: "yesno", unit: "", showIf: "q4 = Vomiting" }),
];

describe("answer codes and skip logic", () => {
  const r = buildQuestionnaire(form);
  if (!r.ok) throw new Error(r.error);
  it("codes yes as 1 and no as 0, other options 1, 2, 3 in order", () => {
    expect(r.questions[1].codes).toEqual({ "1": "Yes", "0": "No" });
    expect(r.questions[3].codes).toEqual({ "1": "Fever", "2": "Vomiting" });
    expect(r.questions[0].codes).toEqual({});
  });
  it("links a question to an earlier answer, matching the answer's wording loosely", () => {
    expect(r.questions[2].showIf).toEqual({ n: 2, value: "Yes" });
    expect(r.questions[4].showIf).toEqual({ n: 4, value: "Vomiting" });
    expect(r.warnings.join(" ")).toMatch(/Question 3 is asked only if question 2 is "Yes"/);
  });
  it("prints the condition on the form and in the codebook", () => {
    expect(questionnaireText(r.questions)).toContain('3. How many days did it last?\n   (Ask only if question 2 is "Yes")');
    const csv = codebookCsv(r.questions).split("\n");
    expect(csv[0].endsWith(",asked_if")).toBe(true);
    expect(csv[3].endsWith(",q2_have_you_had_diarrhoea_in_the = 1")).toBe(true);
  });
  it("refuses conditions on later or option-less questions, and unknown answers", () => {
    expect(buildQuestionnaire([Q({ showIf: "2 = Yes" }), Q({ type: "yesno", text: "Smoke" })])).toEqual({ ok: false, error: "Question 1 can only depend on an earlier question." });
    expect(buildQuestionnaire([Q(), Q({ text: "Height", showIf: "1 = 30" })])).toMatchObject({ ok: false, error: expect.stringMatching(/no answer options/) });
    expect(buildQuestionnaire([Q({ type: "yesno", text: "Smoke", unit: "" }), Q({ text: "How many", showIf: "1 = Maybe" })])).toMatchObject({ ok: false, error: expect.stringMatching(/"Maybe" is not an answer to question 1 \(Yes; No\)/) });
    expect(buildQuestionnaire([Q({ type: "yesno", text: "Smoke", unit: "" }), Q({ text: "How many", showIf: "if smoker" })])).toMatchObject({ ok: false, error: expect.stringMatching(/for example "3 = Yes"/) });
  });
});

describe("XLSForm export", () => {
  const r = buildQuestionnaire(form);
  if (!r.ok) throw new Error(r.error);
  const x = xlsform(r.questions);
  const survey = rows(x.survey), choices = rows(x.choices);
  it("writes the survey sheet with groups, types, required flags and relevant expressions", () => {
    expect(survey[0]).toEqual(["type", "name", "label", "required", "relevant", "hint"]);
    expect(survey.map((s) => s[0])).toEqual(["type", "begin_group", "decimal", "end_group", "begin_group", "select_one q2_have_you_had_diarrhoea_in_the", "decimal", "select_multiple q4_which_symptoms_did_you_have", "select_one q5_did_you_see_a_health_worker", "end_group"]);
    expect(survey[2]).toEqual(["decimal", "q1_what_is_your_age", "What is your age?", "yes", "", "In years"]);
    expect(survey[6][4]).toBe("${q2_have_you_had_diarrhoea_in_the} = '1'");
    expect(survey[8][4]).toBe("selected(${q4_which_symptoms_did_you_have}, '2')");
    expect(survey[7][3]).toBe("");
  });
  it("writes one choice list per question with its codes", () => {
    expect(choices[0]).toEqual(["list_name", "name", "label"]);
    expect(choices.filter((c) => c[0] === "q4_which_symptoms_did_you_have")).toEqual([["q4_which_symptoms_did_you_have", "1", "Fever"], ["q4_which_symptoms_did_you_have", "2", "Vomiting"]]);
  });
  it("keeps tabs and line breaks out of cells", () => {
    const t = buildQuestionnaire([Q({ text: `Age${TAB}now` })]);
    if (!t.ok) throw new Error(t.error);
    expect(rows(xlsform(t.questions).survey)[1]).toHaveLength(6);
  });
});

describe("the Questionnaire Builder tool", () => {
  const tool = INSTRUMENT_BUILDERS.find((b) => b.slug === "questionnaire-builder")!;
  it("returns the XLSForm sheets and passes answer codes to protocol variables", () => {
    const out = tool.run({}, { rows: JSON.stringify(form) }) as { blocks: { title: string }[]; apply: { kind: string; items?: { value_labels?: unknown }[] }[] };
    expect(out.blocks.map((b) => b.title)).toEqual(["Questionnaire", "XLSForm survey sheet (paste into a sheet named survey)", "XLSForm choices sheet (paste into a sheet named choices)"]);
    const vars = out.apply.find((a) => a.kind === "variables")!.items!;
    expect(vars[1].value_labels).toEqual({ "1": "Yes", "0": "No" });
    expect(vars[0].value_labels).toBeNull();
    expect(vars[3].value_labels).toBeNull();
  });
});
