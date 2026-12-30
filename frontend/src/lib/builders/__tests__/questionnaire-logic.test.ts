import { describe, expect, it } from "vitest";
import { buildQuestionnaire, codebookCsv, formId, questionVariables, questionnaireText, rangeText, xlsform, type QRow } from "../instruments";
import { INSTRUMENT_BUILDERS } from "../../tools/builders-instruments";

const Q = (o: Partial<QRow> = {}): QRow => ({ section: "", text: "What is your age", type: "number", options: "", required: "yes", unit: "years", ...o });
const TAB = String.fromCharCode(9);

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
    expect(r.questions[2].showIf).toMatchObject({ n: 2, value: "Yes" });
    expect(r.questions[4].showIf).toMatchObject({ n: 4, value: "Vomiting" });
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
  const x = xlsform(r.questions, "Diarrhoea survey");
  const survey = x.survey, choices = x.choices;
  it("writes the survey sheet with groups, types, required flags and relevant expressions", () => {
    expect(survey[0]).toEqual(["type", "name", "label", "required", "relevant", "constraint", "constraint_message", "hint"]);
    expect(survey.map((s) => s[0])).toEqual(["type", "begin_group", "decimal", "end_group", "begin_group", "select_one q2_have_you_had_diarrhoea_in_the", "decimal", "select_multiple q4_which_symptoms_did_you_have", "select_one q5_did_you_see_a_health_worker", "end_group"]);
    expect(survey[2]).toEqual(["decimal", "q1_what_is_your_age", "What is your age?", "yes", "", "", "", "In years"]);
    expect(survey[6][4]).toBe("${q2_have_you_had_diarrhoea_in_the} = '1'");
    expect(survey[8][4]).toBe("selected(${q4_which_symptoms_did_you_have}, '2')");
    expect(survey[7][3]).toBe("");
    expect(survey.every((row) => row.length === 8)).toBe(true);
  });
  it("writes one choice list per question with its codes", () => {
    expect(choices[0]).toEqual(["list_name", "name", "label"]);
    expect(choices.filter((c) => c[0] === "q4_which_symptoms_did_you_have")).toEqual([["q4_which_symptoms_did_you_have", "1", "Fever"], ["q4_which_symptoms_did_you_have", "2", "Vomiting"]]);
  });
  it("writes a settings sheet with form_title and a valid form_id", () => {
    expect(x.settings).toEqual([["form_title", "form_id"], ["Diarrhoea survey", "diarrhoea_survey"]]);
    expect(formId("2027 Eye survey!")).toBe("form_2027_eye_survey");
    expect(formId("")).toBe("questionnaire");
    expect(formId("!!!")).toBe("questionnaire");
    expect(xlsform(r.questions, "  ").settings[1][0]).toBe("Questionnaire");
  });
  it("keeps tabs and line breaks out of cells", () => {
    const t = buildQuestionnaire([Q({ text: `Age${TAB}now` })]);
    if (!t.ok) throw new Error(t.error);
    expect(xlsform(t.questions).survey[1][2]).toBe("Age now?");
  });
});

describe("choose all that apply: one 0/1 variable per option", () => {
  const r = buildQuestionnaire(form);
  if (!r.ok) throw new Error(r.error);
  const multi = r.questions[3];
  it("names each option's variable after KoBoToolbox's question/choice column, with the slash as _", () => {
    expect(questionVariables(multi).map((v) => [v.variable, v.exportColumn, v.varType, v.option])).toEqual([
      ["q4_which_symptoms_did_you_have_1", "q4_which_symptoms_did_you_have/1", "binary", "Fever"],
      ["q4_which_symptoms_did_you_have_2", "q4_which_symptoms_did_you_have/2", "binary", "Vomiting"],
    ]);
    expect(questionVariables(r.questions[0]).map((v) => v.variable)).toEqual(["q1_what_is_your_age"]);
  });
  it("lists each option as its own row in the codebook, and skip logic points at the option's column", () => {
    const csv = codebookCsv(r.questions).split("\n");
    expect(csv[0]).toBe("variable,kobo_column,question,type,values,unit,range,required,section,asked_if");
    expect(csv).toContain("q4_which_symptoms_did_you_have_1,q4_which_symptoms_did_you_have/1,Which symptoms did you have? Fever,binary,1=Yes; 0=No,,,no,Health,");
    expect(csv.find((l) => l.startsWith("q5_"))!.endsWith(",q4_which_symptoms_did_you_have_2 = 1")).toBe(true);
    expect(csv).toHaveLength(1 + 6);
  });
});

describe("whole numbers and allowed ranges", () => {
  const ranged = [
    Q({ type: "integer", min: "0", max: "120" }),
    Q({ text: "Weight", type: "number", unit: "kg", min: "2.5" }),
    Q({ text: "Score", type: "integer", unit: "points", max: "10" }),
    Q({ text: "Name", type: "text", unit: "", min: "abc", max: "1" }),
  ];
  const r = buildQuestionnaire(ranged);
  if (!r.ok) throw new Error(r.error);
  it("reads the range for number questions only", () => {
    expect(r.questions.map((q) => [q.type, q.min, q.max])).toEqual([["integer", 0, 120], ["number", 2.5, null], ["integer", null, 10], ["text", null, null]]);
    expect(r.questions.map(rangeText)).toEqual(["0 to 120", "at least 2.5", "at most 10", ""]);
  });
  it("writes integer types and constraints with a message", () => {
    const s = xlsform(r.questions).survey;
    expect(s[1]).toEqual(["integer", "q1_what_is_your_age", "What is your age?", "yes", "", ". >= 0 and . <= 120", "Enter a whole number from 0 to 120 years.", "In years"]);
    expect(s[2].slice(0, 1).concat(s[2].slice(5, 7))).toEqual(["decimal", ". >= 2.5", "Enter a number at least 2.5 kg."]);
    expect(s[3].slice(5, 7)).toEqual([". <= 10", "Enter a whole number at most 10 points."]);
    expect(s[4].slice(5, 7)).toEqual(["", ""]);
  });
  it("shows the range on the printed form and in the codebook", () => {
    expect(questionnaireText(r.questions)).toContain("   ______ years (0 to 120)");
    expect(codebookCsv(r.questions).split("\n")[1]).toBe("q1_what_is_your_age,q1_what_is_your_age,What is your age?,continuous,,years,0 to 120,yes,,");
  });
  it("refuses a range that is not a number, not whole for whole numbers, or not lowest below highest", () => {
    expect(buildQuestionnaire([Q({ min: "ten" })])).toMatchObject({ ok: false, error: expect.stringMatching(/Question 1: the lowest allowed value must be a number/) });
    expect(buildQuestionnaire([Q({ type: "integer", max: "9.5" })])).toMatchObject({ ok: false, error: expect.stringMatching(/whole number, so its highest allowed value must be a whole number/) });
    expect(buildQuestionnaire([Q({ min: "10", max: "10" })])).toMatchObject({ ok: false, error: expect.stringMatching(/lowest allowed value \(10\) must be below the highest \(10\)/) });
    expect(buildQuestionnaire([Q({ min: "50", max: "5" })]).ok).toBe(false);
    expect(buildQuestionnaire([Q({ type: "integer", min: "-5", max: "5" })]).ok).toBe(true);
  });
  it("still warns when a whole number has no unit", () => {
    const w = buildQuestionnaire([Q({ type: "integer", unit: "" })]);
    expect(w.ok && w.warnings.join(" ")).toMatch(/asks for a number without a unit/);
  });
});

describe("the Questionnaire Builder tool", () => {
  const tool = INSTRUMENT_BUILDERS.find((b) => b.slug === "questionnaire-builder")!;
  type Out = { blocks: { title: string }[]; xlsx: { filename: string; sheets: { name: string; rows: string[][] }[] }; apply: { kind: string; items?: { variable_name: string; variable_type: string; value_labels?: unknown; description?: string }[] }[] };
  it("returns the printable form and an XLSForm workbook instead of pasted text sheets", () => {
    const out = tool.run({}, { title: "Diarrhoea survey", rows: JSON.stringify(form) }) as unknown as Out;
    expect(out.blocks.map((b) => b.title)).toEqual(["Questionnaire"]);
    expect(out.xlsx.filename).toBe("diarrhoea_survey_xlsform.xlsx");
    expect(out.xlsx.sheets.map((s) => s.name)).toEqual(["survey", "choices", "settings"]);
  });
  it("passes answer codes to protocol variables, with one binary variable per 'choose all' option", () => {
    const out = tool.run({}, { rows: JSON.stringify(form) }) as unknown as Out;
    const vars = out.apply.find((a) => a.kind === "variables")!.items!;
    expect(vars.map((v) => v.variable_name)).toEqual(["q1_what_is_your_age", "q2_have_you_had_diarrhoea_in_the", "q3_how_many_days_did_it_last", "q4_which_symptoms_did_you_have_1", "q4_which_symptoms_did_you_have_2", "q5_did_you_see_a_health_worker"]);
    expect(vars[1].value_labels).toEqual({ "1": "Yes", "0": "No" });
    expect(vars[0].value_labels).toBeNull();
    expect(vars[3]).toMatchObject({ variable_type: "binary", value_labels: { "1": "Yes", "0": "No" } });
    expect(vars[3].description).toBe("Which symptoms did you have? Option: Fever (1 if chosen, 0 if not; KoBoToolbox column q4_which_symptoms_did_you_have/1).");
  });
  it("keeps the example's rating-scale statement a statement, on the form and in the protocol variable", () => {
    const out = tool.run({}, Object.fromEntries(tool.fields.map((f) => [f.id, f.default]))) as unknown as Out;
    const row = out.xlsx.sheets[0].rows.find((r) => /clinic_staff/.test(r[1]))!;
    expect(row[2]).toBe("The clinic staff explained my treatment clearly");
    const v = out.apply.find((a) => a.kind === "variables")!.items!.find((x) => /clinic_staff/.test(x.variable_name))!;
    expect(v.description).toBe("The clinic staff explained my treatment clearly. Options: 1 Strongly disagree; 2 Disagree; 3 Neither agree nor disagree; 4 Agree; 5 Strongly agree.");
  });
  it("uses a whole number with a sensible range for age in the example", () => {
    const rows = JSON.parse(tool.fields.find((f) => f.id === "rows")!.default) as QRow[];
    expect(rows[0]).toMatchObject({ text: "What is your age", type: "integer", min: "0", max: "120" });
    const out = tool.run({}, Object.fromEntries(tool.fields.map((f) => [f.id, f.default]))) as unknown as Out;
    const survey = out.xlsx.sheets[0].rows;
    expect(survey.find((row) => row[1] === "q1_what_is_your_age")!.slice(0, 1)).toEqual(["integer"]);
    expect(out.apply.find((a) => a.kind === "variables")!.items![0].description).toMatch(/Allowed range: 0 to 120 years\./);
  });
});
