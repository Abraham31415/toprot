import { describe, expect, it } from "vitest";
import { SCALES, SCALE_POINTS, buildQuestionnaire, choicesFor, codebookCsv, normalizeRows, questionVariables, questionnaireText, xlsform, type QRow } from "../questionnaire";
import { blankRow, canMoveDown, canMoveUp, conditionSources, duplicate, freshId, insertBlock, move, numbers, readRows, remove, writeRows, type ERow } from "../questionnaire-edit";
import { answerProblem, isAsked, nextAsked } from "../questionnaire-preview";
import { QUESTION_BLOCKS } from "../questionnaire-blocks";
import { INSTRUMENT_BUILDERS } from "../../tools/builders-instruments";

const R = (id: string, o: Partial<ERow> = {}): ERow => ({ id, section: "", text: `Question ${id}`, type: "yesno", options: "", required: "yes", unit: "", ...o });
const build = (rows: QRow[]) => { const r = buildQuestionnaire(rows); if (!r.ok) throw new Error(r.error); return r; };

describe("skip logic follows the question, not its number", () => {
  const rows: ERow[] = [R("smoke", { text: "Do you smoke" }), R("age", { text: "Age", type: "integer", unit: "years" }), R("packs", { text: "Packs a day", type: "integer", unit: "packs", showIfId: "smoke", showIfValue: "Yes" })];
  it("keeps the condition when questions are reordered", () => {
    const before = build(rows).questions[2];
    expect(before.showIf).toEqual({ id: "smoke", n: 1, value: "Yes" });
    const moved = move(rows, 1, -1); // age to the top
    expect(moved.map((r) => r.id)).toEqual(["age", "smoke", "packs"]);
    const after = build(moved).questions[2];
    expect(after.showIf).toEqual({ id: "smoke", n: 2, value: "Yes" });
    expect(xlsform(build(moved).questions).survey[3][4]).toBe("${q2_do_you_smoke} = '1'");
    expect(questionnaireText(build(moved).questions)).toContain('(Ask only if question 2 is "Yes")');
  });
  it("refuses a move that would put a question above the one it depends on", () => {
    const r2: ERow[] = [rows[0], rows[2], rows[1]];
    expect(canMoveUp(r2, 1)).toBe(false);
    expect(canMoveDown(r2, 0)).toBe(false);
    expect(move(r2, 1, -1)).toBe(r2);
    expect(canMoveUp(r2, 0)).toBe(false);
    expect(canMoveDown(r2, 2)).toBe(false);
    expect(canMoveDown(r2, 1)).toBe(true);
  });
  it("reports a condition on a later or removed question", () => {
    expect(buildQuestionnaire([R("a", { showIfId: "b", showIfValue: "Yes" }), R("b")])).toEqual({ ok: false, error: "Question 1 can only depend on an earlier question." });
    expect(buildQuestionnaire([R("a", { showIfId: "gone", showIfValue: "Yes" })])).toMatchObject({ ok: false, error: expect.stringMatching(/no longer in the questionnaire/) });
  });
  it("reads old drafts written as \"2 = Yes\" and converts them to ids", () => {
    const old: QRow[] = [{ section: "", text: "Smoke", type: "yesno", options: "", required: "yes", unit: "" }, { section: "", text: "", type: "text", options: "", required: "yes", unit: "" }, { section: "", text: "Packs", type: "integer", options: "", required: "yes", unit: "packs", showIf: "1 = yes" }];
    const n = normalizeRows(old);
    expect(n.ok && n.rows.map((r) => [r.id, r.showIfId ?? "", r.showIfValue ?? ""])).toEqual([["r1", "", ""], ["r2", "", ""], ["r3", "r1", "yes"]]);
    expect(readRows(JSON.stringify(old))[2]).toMatchObject({ id: "r3", showIfId: "r1" });
    expect(build(old).questions[1].showIf).toEqual({ id: "r1", n: 1, value: "Yes" });
  });
  it("lists only earlier questions with answers as condition sources, numbered as on the form", () => {
    const rs: ERow[] = [R("n1", { type: "note", text: "Read this" }), R("a"), R("t", { type: "text" }), R("c", { type: "single", options: "X; Y" })];
    expect(conditionSources(rs, 3)).toEqual([{ id: "a", n: 1, text: "Question a", answers: ["Yes", "No"] }]);
    expect(numbers(rs)).toEqual([0, 1, 2, 3]);
  });
});

describe("editing operations", () => {
  const rows: ERow[] = [R("a"), R("b", { showIfId: "a", showIfValue: "Yes" }), R("c", { showIfId: "a", showIfValue: "No" })];
  it("duplicates below with a new id and the same condition", () => {
    const d = duplicate(rows, 1, "b2");
    expect(d.map((r) => r.id)).toEqual(["a", "b", "b2", "c"]);
    expect(d[2]).toMatchObject({ showIfId: "a", text: "Question b" });
  });
  it("removing a question frees the questions that depended on it", () => {
    const { rows: next, freed } = remove(rows, 0);
    expect(next.map((r) => r.showIfId)).toEqual(["", ""]);
    expect(freed).toEqual([1, 2]);
  });
  it("makes ids that are not taken", () => {
    let k = 0;
    const seq = () => ["x", "x", "y"][k++];
    expect(freshId(["q_x"], seq)).toBe("q_y");
  });
  it("writes rows compactly and reads them back", () => {
    const text = writeRows([blankRow("q_1", "Health")]);
    expect(JSON.parse(text)).toEqual([{ id: "q_1", section: "Health", text: "", type: "single", options: "", required: "yes", unit: "" }]);
    expect(readRows(text)[0].id).toBe("q_1");
    expect(readRows("not json")).toEqual([]);
    const translated = readRows(writeRows([{ ...blankRow("q_2"), text: "Age", text2: "Emyaka", options2: "A\nB", dk: "yes", scale: "frequency", points: "3" }]))[0];
    expect(translated).toMatchObject({ text2: "Emyaka", options2: "A\nB", dk: "yes", scale: "frequency", points: "3" });
  });
  it("inserts a block with fresh ids and keeps its internal skip logic", () => {
    const block = QUESTION_BLOCKS.find((b) => b.id === "interview")!;
    let k = 0;
    const out = insertBlock([R("a")], block.rows, () => `new${++k}`);
    expect(out).toHaveLength(1 + block.rows.length);
    const note = out.at(-1)!;
    expect(note.type).toBe("note");
    expect(note.showIfId).toBe("new5");
    expect(out[5]).toMatchObject({ id: "new5", type: "yesno" });
  });
});

describe("answer options for health surveys", () => {
  it("adds Don't know 88, Refused 99 and Other 96 with those codes", () => {
    expect(choicesFor({ type: "single", options: "A; B", dk: "yes", refused: "yes", other: "yes" })).toEqual([["1", "A"], ["2", "B"], ["96", "Other, please specify"], ["88", "Don't know"], ["99", "Refused"]]);
    expect(choicesFor({ type: "yesno", options: "", dk: "yes", other: "yes" })).toEqual([["1", "Yes"], ["0", "No"], ["88", "Don't know"]]);
    expect(choicesFor({ type: "text", options: "A", dk: "yes" })).toEqual([]);
  });
  it("codes every scale kind and size in order from 1", () => {
    for (const kind of Object.keys(SCALES)) for (const p of SCALE_POINTS) {
      const c = choicesFor({ type: "scale", options: "", scale: kind, points: String(p) });
      expect(c.map(([code]) => code)).toEqual(Array.from({ length: p }, (_, k) => String(k + 1)));
      expect(new Set(c.map(([, l]) => l)).size).toBe(p);
    }
    expect(choicesFor({ type: "scale", options: "", scale: "frequency", points: "4" }).map(([, l]) => l)).toEqual(["Never", "Sometimes", "Often", "Always"]);
    expect(choicesFor({ type: "scale", options: "" })).toHaveLength(5);
  });
  it("Other adds a text question shown only when Other is chosen", () => {
    const r = build([R("w", { text: "Main water source", type: "single", options: "Tap; Well", other: "yes" }), R("s", { text: "Which symptoms", type: "multi", options: "Fever; Cough", other: "yes", dk: "yes", required: "no", showIfId: "w", showIfValue: "Tap" })]);
    const survey = xlsform(r.questions).survey;
    expect(survey[2]).toEqual(["text", "q1_main_water_source_other", "Please specify the other answer", "yes", "selected(${q1_main_water_source}, '96')", "", "", ""]);
    expect(survey[4][4]).toBe("${q1_main_water_source} = '1' and selected(${q2_which_symptoms}, '96')");
    expect(survey[3].slice(5, 7)).toEqual(["not(selected(., '88') and count-selected(.) > 1)", "Don't know cannot be chosen with other answers."]);
    const csv = codebookCsv(r.questions).split("\n");
    expect(csv.find((l) => l.startsWith("q1_main_water_source_other,"))!.endsWith(",q1_main_water_source = 96")).toBe(true);
    expect(csv.find((l) => l.startsWith("q2_which_symptoms_other,"))!.endsWith(",q2_which_symptoms_96 = 1")).toBe(true);
    expect(questionVariables(r.questions[1]).map((v) => v.variable)).toEqual(["q2_which_symptoms_1", "q2_which_symptoms_2", "q2_which_symptoms_96", "q2_which_symptoms_88", "q2_which_symptoms_other"]);
    expect(questionnaireText(r.questions)).toContain("[ ] Other, please specify: ____________________");
  });
  it("refuses extra codes when there are so many options that codes would clash", () => {
    const opts = Array.from({ length: 90 }, (_, k) => `Option ${k}`).join("; ");
    expect(buildQuestionnaire([R("a", { type: "single", options: opts, dk: "yes" })])).toMatchObject({ ok: false, error: expect.stringMatching(/too many options/) });
    expect(buildQuestionnaire([R("a", { type: "single", options: opts })]).ok).toBe(true);
  });
});

describe("notes, times and GPS", () => {
  const r = build([
    R("intro", { type: "note", text: "Read the consent statement first." }),
    R("a", { text: "Age", type: "integer", unit: "years" }),
    R("t", { text: "Time of arrival", type: "time" }),
    R("g", { text: "Home location", type: "gps", required: "no" }),
    R("n2", { type: "note", text: "Thank the respondent.", section: "End" }),
  ]);
  it("does not number notes or make variables for them", () => {
    expect(r.questions.map((q) => [q.n, q.variable])).toEqual([[0, "note_1"], [1, "q1_age"], [2, "q2_time_of_arrival"], [3, "q3_home_location"], [0, "note_2"]]);
    expect(questionVariables(r.questions[0])).toEqual([]);
    expect(codebookCsv(r.questions)).not.toContain("note_");
    expect(r.questions[0].required).toBe(false);
  });
  it("writes note, time and geopoint rows in the XLSForm", () => {
    const s = xlsform(r.questions).survey;
    expect(s.map((x) => x[0])).toEqual(["type", "note", "integer", "time", "geopoint", "begin_group", "note", "end_group"]);
    expect(s[1].slice(0, 4)).toEqual(["note", "note_1", "Read the consent statement first.", ""]);
  });
  it("gives GPS latitude, longitude, altitude and precision columns named as KoBoToolbox exports them", () => {
    expect(questionVariables(r.questions[3]).map((v) => [v.variable, v.exportColumn, v.unit])).toEqual([
      ["q3_home_location_latitude", "_q3_home_location_latitude", "decimal degrees"],
      ["q3_home_location_longitude", "_q3_home_location_longitude", "decimal degrees"],
      ["q3_home_location_altitude", "_q3_home_location_altitude", "metres"],
      ["q3_home_location_precision", "_q3_home_location_precision", "metres"],
    ]);
    expect(codebookCsv(r.questions)).toContain("q2_time_of_arrival,q2_time_of_arrival,Time of arrival?,time,");
  });
  it("prints notes unnumbered and sensible blanks for time and GPS", () => {
    const t = questionnaireText(r.questions);
    expect(t.startsWith("NOTE: Read the consent statement first.\n1. Age?")).toBe(true);
    expect(t).toContain("   __ : __ (24-hour clock)");
    expect(t).toContain("Latitude __________  Longitude __________");
  });
  it("needs at least one question that is not a note", () => {
    expect(buildQuestionnaire([R("x", { type: "note", text: "Hello" })])).toEqual({ ok: false, error: "Add at least one question." });
  });
});

describe("preview as respondent", () => {
  const r = build([
    R("smoke", { text: "Do you smoke" }),
    R("packs", { text: "Packs a day", type: "integer", unit: "packs", min: "1", max: "10", showIfId: "smoke", showIfValue: "Yes" }),
    R("brand", { text: "Which brands", type: "multi", options: "A; B", dk: "yes", other: "yes", showIfId: "smoke", showIfValue: "Yes" }),
    R("a_only", { text: "Why brand A", type: "text", required: "no", showIfId: "brand", showIfValue: "A" }),
    R("end", { type: "note", text: "Thank you." }),
  ]);
  const qs = r.questions;
  const byId = new Map(qs.map((q) => [q.id, q]));
  it("skips questions whose condition is not met, including chains", () => {
    expect(nextAsked(qs, {}, -1)).toBe(0);
    expect(nextAsked(qs, { smoke: "0" }, 0)).toBe(4);
    expect(nextAsked(qs, { smoke: "1" }, 0)).toBe(1);
    expect(nextAsked(qs, { smoke: "1", brand: ["2"] }, 2)).toBe(4);
    expect(nextAsked(qs, { smoke: "1", brand: ["1", "2"] }, 2)).toBe(3);
    expect(isAsked(qs[3], { smoke: "0", brand: ["1"] }, byId)).toBe(false);
    expect(nextAsked(qs, {}, 4)).toBe(-1);
  });
  it("checks answers the way the form would", () => {
    expect(answerProblem(qs[0], undefined)).toBe("This question needs an answer.");
    expect(answerProblem(qs[1], "2.5")).toBe("Enter a whole number.");
    expect(answerProblem(qs[1], "12")).toBe("Enter a value from 1 to 10.");
    expect(answerProblem(qs[1], "3")).toBeNull();
    expect(answerProblem(qs[2], ["88", "1"])).toBe("\"Don't know\" cannot be chosen with other answers.");
    expect(answerProblem(qs[2], ["96"], "")).toBe("Please specify the other answer.");
    expect(answerProblem(qs[2], ["96"], "Local")).toBeNull();
    expect(answerProblem(qs[3], "")).toBeNull();
    expect(answerProblem(qs[4], undefined)).toBeNull();
  });
});

describe("ready-made blocks", () => {
  it("each block builds on its own with unique ids and no errors", () => {
    for (const b of QUESTION_BLOCKS) {
      expect(new Set(b.rows.map((r) => r.id)).size).toBe(b.rows.length);
      const r = buildQuestionnaire(b.rows);
      expect(r.ok, b.id).toBe(true);
      if (r.ok) expect(r.warnings.filter((w) => !/pilot-test|required only then/.test(w)), b.id).toEqual([]);
    }
  });
  it("all three blocks together still build, with unique variable names", () => {
    let k = 0;
    const all = QUESTION_BLOCKS.reduce<ERow[]>((rows, b) => insertBlock(rows, b.rows, () => `x${++k}`), []);
    const r = build(all);
    const vars = r.questions.flatMap(questionVariables).map((v) => v.variable);
    expect(new Set(vars).size).toBe(vars.length);
  });
});

describe("the Questionnaire Builder tool with the new options", () => {
  const tool = INSTRUMENT_BUILDERS.find((b) => b.slug === "questionnaire-builder")!;
  it("uses the dedicated editor and an example with skip logic by id", () => {
    const f = tool.fields.find((x) => x.id === "rows")!;
    expect(f.editor).toBe("questionnaire");
    expect(JSON.parse(f.default)[3]).toMatchObject({ showIfId: "diarrhoea", showIfValue: "Yes" });
  });
  it("recomputes on the server from stored rows, describing GPS, time and Other variables", () => {
    const rows = [R("t", { text: "Time seen", type: "time" }), R("g", { text: "Where", type: "gps" }), R("w", { text: "Water source", type: "single", options: "Tap; Well", other: "yes" })];
    const out = tool.run({}, { title: "T", rows: JSON.stringify(rows) });
    const items = out.apply!.find((a) => a.kind === "variables")! as { items: { variable_name: string; variable_type: string; description?: string | null; value_labels?: Record<string, string> | null }[] };
    const by = Object.fromEntries(items.items.map((v) => [v.variable_name, v]));
    expect(by.q1_time_seen).toMatchObject({ variable_type: "text", description: "Time seen? Time of day (HH:MM)." });
    expect(by.q2_where_latitude.description).toBe("Where? Latitude, in decimal degrees (KoBoToolbox column _q2_where_latitude).");
    expect(by.q3_water_source.value_labels).toEqual({ "1": "Tap", "2": "Well", "96": "Other, please specify" });
    expect(by.q3_water_source_other.description).toBe("Water source? The answer written in when Other (96) is chosen.");
  });
});
