import { describe, expect, it } from "vitest";
import { Packer } from "docx";
import { strFromU8, unzipSync } from "fflate";
import { buildQuestionnaire, codebookCsv, definitionInputs, languageLabel, questionnaireText, untranslated, xlsform, type QRow } from "../questionnaire";
import { buildQuestionnaireDocx, goTos, questionnaireDocxFromInputs } from "../questionnaire-docx";
import { importXlsform, type Sheet } from "../questionnaire-import";
import { collectQuestionnaires, latestVersions, questionnaireAppendices, type QuestionnaireVersionRow } from "../../package/questionnaires";
import { buildXlsx } from "../../xlsx/write";
import { readXlsx } from "../../datastudio/parse/xlsx";
import { INSTRUMENT_BUILDERS } from "../../tools/builders-instruments";

const R = (id: string, o: Partial<QRow> = {}): QRow => ({ id, section: "", text: `Question ${id}`, type: "yesno", options: "", required: "yes", unit: "", ...o });
const build = (rows: QRow[]) => { const r = buildQuestionnaire(rows); if (!r.ok) throw new Error(r.error); return r.questions; };

const FORM: QRow[] = [
  R("age", { section: "About you", text: "What is your age", type: "integer", unit: "years", min: "0", max: "120", text2: "Emyaka gyo giri emeka" }),
  R("smoke", { section: "About you", text: "Do you smoke", dk: "yes", text2: "Onywa sigala", options2: "Yee\nNedda\nSimanyi" }),
  R("packs", { section: "About you", text: "How many packs a day", type: "number", unit: "packs", min: "0.5", showIfId: "smoke", showIfValue: "Yes" }),
  R("water", { section: "Home", text: "Main source of drinking water", type: "single", options: "Tap\nWell", other: "yes", refused: "yes" }),
  R("assets", { section: "Home", text: "Which items does the household own", type: "multi", options: "Radio; Phone", dk: "yes", required: "no" }),
  R("radio_use", { section: "Home", text: "How often do you listen to the radio", type: "scale", scale: "frequency", points: "4", showIfId: "assets", showIfValue: "Radio" }),
  R("seen", { section: "Home", text: "Time the visit ended", type: "time" }),
  R("where", { section: "Home", text: "Location of the home", type: "gps", required: "no" }),
  R("bye", { section: "Home", type: "note", text: "Thank the respondent." }),
];

describe("a second language", () => {
  const qs = build(FORM);
  it("cleans the language name for XLSForm headers", () => {
    expect(languageLabel("  Luganda (lg) ")).toBe("Luganda (lg)");
    expect(languageLabel("label::Swahili")).toBe("label Swahili");
    expect(languageLabel(undefined)).toBe("");
  });
  it("writes label::English (en) and label::<language> columns, falling back to English where untranslated", () => {
    const x = xlsform(qs, "Survey", "Luganda (lg)");
    expect(x.survey[0]).toEqual(["type", "name", "label::English (en)", "label::Luganda (lg)", "required", "relevant", "constraint", "constraint_message::English (en)", "constraint_message::Luganda (lg)", "hint::English (en)", "hint::Luganda (lg)"]);
    const age = x.survey.find((r) => r[1] === "q1_what_is_your_age")!;
    expect(age.slice(2, 4)).toEqual(["What is your age?", "Emyaka gyo giri emeka"]);
    const packs = x.survey.find((r) => r[1] === "q3_how_many_packs_a_day")!;
    expect(packs.slice(2, 4)).toEqual(["How many packs a day?", "How many packs a day?"]);
    expect(x.choices[0]).toEqual(["list_name", "name", "label::English (en)", "label::Luganda (lg)"]);
    expect(x.choices.filter((c) => c[0] === "q2_do_you_smoke").map((c) => c.slice(1))).toEqual([["1", "Yes", "Yee"], ["0", "No", "Nedda"], ["88", "Don't know", "Simanyi"]]);
    expect(x.settings).toEqual([["form_title", "form_id", "default_language"], ["Survey", "survey", "English (en)"]]);
    expect(x.survey.every((r) => r.length === x.survey[0].length)).toBe(true);
  });
  it("keeps single-language headers when no language is set", () => {
    expect(xlsform(qs).survey[0][2]).toBe("label");
  });
  it("shows both languages side by side on the printed text and lists what is untranslated", () => {
    const t = questionnaireText(qs, "Luganda (lg)");
    expect(t).toContain("1. What is your age? / Emyaka gyo giri emeka");
    expect(t).toContain("[ ] Yes / Yee");
    expect(questionnaireText(qs)).not.toContain(" / Yee");
    expect(untranslated(qs).slice(0, 3)).toEqual(["3", "4", "5"]);
  });
});

describe("Word questionnaire", () => {
  const qs = build(FORM);
  it("works out where each answer sends the interviewer", () => {
    const g = goTos(qs);
    expect(g.get("smoke")).toEqual(new Map([["0", "Q4"], ["88", "Q4"]]));
    expect(g.has("assets")).toBe(false);
    const last = build([R("a"), R("b", { showIfId: "a", showIfValue: "Yes" })]);
    expect(goTos(last).get("a")).toEqual(new Map([["0", "the end"]]));
  });
  const text = async (language = "") => {
    const files = unzipSync(new Uint8Array(await Packer.toBuffer(buildQuestionnaireDocx(qs, { title: "Household survey", language }))));
    return strFromU8(files["word/document.xml"]).replace(/<[^>]+>/g, "").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
  };
  it("has the title, interviewer ID and date, sections, numbers, tick boxes with codes and go-to instructions", async () => {
    const t = await text();
    for (const s of ["Household survey", "Interviewer ID", "Date of interview", "ABOUT YOU", "HOME", "1. What is your age?", "☐ No  (0)   → Go to Q4", "Ask only if Q2 is “Yes”".replace(/“|”/g, '"'), "Ask only if \"Radio\" was chosen in Q5", "Tick all that apply", "Other, please specify  (96): ____", "__ __ : __ __", "Latitude", "Thank the respondent.", "(0 to 120)"]) {
      expect(t, s).toContain(s);
    }
  });
  it("puts the second language beside the English", async () => {
    const t = await text("Luganda (lg)");
    expect(t).toContain("Languages: English (en) and Luganda (lg)");
    expect(t).toContain("What is your age?Emyaka gyo giri emeka");
    expect(t).toContain("☐ Yes  (1)☐ Yee");
  });
  it("builds from the tool's inputs, or reports the questionnaire's error", () => {
    const ok = questionnaireDocxFromInputs({ title: "My: survey!", lang2: "", rows: JSON.stringify(FORM) });
    expect(ok.ok && ok.filename).toBe("My_survey.docx");
    expect(questionnaireDocxFromInputs({ title: "", rows: "[]" })).toEqual({ ok: false, error: "Add at least one question." });
  });
});

/** The XLSForm as the import would read it from a workbook. */
async function asSheets(x: { survey: string[][]; choices: string[][]; settings: string[][] }) {
  const bytes = buildXlsx([{ name: "survey", rows: x.survey }, { name: "choices", rows: x.choices }, { name: "settings", rows: x.settings }]);
  const read = async (n: string) => (await readXlsx(bytes, n)).sheet.rows as Sheet;
  return { survey: await read("survey"), choices: await read("choices"), settings: await read("settings") };
}

describe("importing an XLSForm", () => {
  it("reads back this builder's own export with nothing lost", async () => {
    const qs = build(FORM);
    const r = importXlsform(await asSheets(xlsform(qs, "Household survey", "Luganda (lg)")));
    if (!r.ok) throw new Error(r.error);
    expect(r.title).toBe("Household survey");
    expect(r.language).toBe("Luganda (lg)");
    expect(r.dropped).toEqual([]);
    const again = build(r.rows);
    expect(again.map((q) => [q.n, q.type, q.text, q.section, q.required, q.min, q.max, q.unit, q.choices, q.showIf && [q.showIf.n, q.showIf.value], q.other])).toEqual(
      qs.map((q) => [q.n, q.type, q.text, q.section, q.required, q.min, q.max, q.unit, q.choices, q.showIf && [q.showIf.n, q.showIf.value], q.other]));
    expect(again[0].text2).toBe("Emyaka gyo giri emeka");
    expect(again[1].labels2).toEqual(["Yee", "Nedda", "Simanyi"]);
    expect(codebookCsv(again)).toBe(codebookCsv(qs));
  });
  it("maps a foreign form's types, groups and simple conditions, and lists what it drops", () => {
    const survey: Sheet = [
      ["type", "name", "label", "required", "relevant", "constraint", "hint"],
      ["start", "start", "", "", "", "", ""],
      ["deviceid", "deviceid", "", "", "", "", ""],
      ["begin_group", "g1", "Household", "", "", "", ""],
      ["select_one yn", "has_net", "Does the household own a mosquito net?", "true()", "", "", ""],
      ["integer", "nets", "How many nets?", "yes", "${has_net} = 'y'", ". >= 1 and . <= 20", "In nets"],
      ["select_multiple fuel", "fuel", "Which fuels are used?", "", "", "", "Tick all"],
      ["select_one sat", "sat", "How satisfied are you?", "", "", "", ""],
      ["select_one fuel or_other", "main_fuel", "Main fuel", "", "selected(${fuel}, 'char')", "", ""],
      ["calculate", "total", "", "", "", "", ""],
      ["decimal", "weight", "Weight", "", "${nets} > 2", ". > 3", ""],
      ["begin_repeat", "members", "Members", "", "", "", ""],
      ["text", "member_name", "Name", "", "", "", ""],
      ["integer", "member_age", "Age", "", "", "", ""],
      ["end_repeat", "", "", "", "", "", ""],
      ["image", "photo", "Photo of the house", "", "", "", ""],
      ["end_group", "", "", "", "", "", ""],
      ["acknowledge", "ok", "Done", "", "", "", ""],
    ];
    const choices: Sheet = [
      ["list_name", "name", "label"],
      ["yn", "n", "No"], ["yn", "y", "Yes"],
      ["fuel", "char", "Charcoal"], ["fuel", "wood", "Firewood; sticks"], ["fuel", "88", "Not sure"],
      ["sat", "1", "Very dissatisfied"], ["sat", "2", "Dissatisfied"], ["sat", "3", "Neither satisfied nor dissatisfied"], ["sat", "4", "Satisfied"], ["sat", "5", "Very satisfied"],
    ];
    const r = importXlsform({ survey, choices, settings: [["form_title"], ["Nets survey"]] });
    if (!r.ok) throw new Error(r.error);
    expect(r.title).toBe("Nets survey");
    expect(r.rows.map((x) => [x.type, x.section, x.text])).toEqual([
      ["yesno", "Household", "Does the household own a mosquito net?"],
      ["integer", "Household", "How many nets?"],
      ["multi", "Household", "Which fuels are used?"],
      ["scale", "Household", "How satisfied are you?"],
      ["single", "Household", "Main fuel"],
      ["number", "Household", "Weight"],
    ]);
    expect(r.rows[0].required).toBe("yes");
    expect(r.rows[1]).toMatchObject({ showIfId: r.rows[0].id, showIfValue: "Yes", min: "1", max: "20", unit: "nets" });
    expect(r.rows[2]).toMatchObject({ options: "Charcoal\nFirewood, sticks", dk: "yes" });
    expect(r.rows[3]).toMatchObject({ scale: "satisfaction", points: "5" });
    expect(r.rows[4]).toMatchObject({ other: "yes", showIfId: r.rows[2].id, showIfValue: "Charcoal" });
    expect(r.rows[5].showIfId ?? "").toBe("");
    const dropped = r.dropped.join("\n");
    expect(dropped).toMatch(/"total" \(calculate\): this question type is not supported/);
    expect(dropped).toMatch(/"photo" \(image\)/);
    expect(dropped).toMatch(/"ok" \(acknowledge\)/);
    expect(dropped).toMatch(/Repeat group "Members" and its 2 questions/);
    expect(dropped).toMatch(/"weight": the constraint ". > 3" was not kept/);
    expect(dropped).toMatch(/"weight": the condition "\$\{nets\} > 2" was not kept/);
    expect(dropped).toMatch(/2 automatic metadata fields/);
    expect(dropped).toMatch(/1 hint/);
    expect(r.notes.join(" ")).toMatch(/renumbered.*has_net.*fuel/);
    expect(r.notes.join(" ")).toMatch(/Semicolons/);
    expect(buildQuestionnaire(r.rows).ok).toBe(true);
  });
  it("refuses sheets that are not an XLSForm or have no supported questions", () => {
    expect(importXlsform({ survey: [] })).toEqual({ ok: false, error: "The survey sheet is empty." });
    expect(importXlsform({ survey: [["a", "b"], ["x", "y"]] })).toMatchObject({ ok: false, error: expect.stringMatching(/type and name columns/) });
    expect(importXlsform({ survey: [["type", "name", "label"], ["calculate", "x", ""]] })).toMatchObject({ ok: false, error: expect.stringMatching(/No questions/) });
  });
  it("uses the default language as the main one when labels are all translated", () => {
    const r = importXlsform({
      survey: [["type", "name", "label::Luganda (lg)", "label::English (en)"], ["text", "n", "Erinnya", "Name"]],
      settings: [["form_title", "default_language"], ["T", "English (en)"]],
    });
    expect(r.ok && [r.rows[0].text, r.rows[0].text2, r.language]).toEqual(["Name", "Erinnya", "Luganda (lg)"]);
  });
});

describe("saved questionnaires in the packages", () => {
  const def = (title: string) => ({ v: 1, title, language: "", rows: FORM });
  const rows: QuestionnaireVersionRow[] = [
    { questionnaire_id: "a", title: "Baseline", version_number: 1, definition: def("Baseline"), created_at: "2026-12-01T00:00:00Z" },
    { questionnaire_id: "a", title: "Baseline", version_number: 2, definition: def("Baseline"), created_at: "2026-12-02T00:00:00Z" },
    { questionnaire_id: "b", title: "Follow-up", version_number: 1, definition: { rows: "nonsense" }, created_at: "2026-12-03T00:00:00Z" },
  ];
  it("takes the latest version of each questionnaire", () => {
    expect(latestVersions(rows).map((r) => [r.questionnaire_id, r.version_number])).toEqual([["b", 1], ["a", 2]]);
    expect(definitionInputs(def("X")).title).toBe("X");
    expect(definitionInputs(null)).toEqual({ title: "", lang2: "", rows: "[]" });
  });
  it("adds a Word form, an XLSForm and a codebook to the publication package, and notes what could not be read", async () => {
    const out = await collectQuestionnaires(rows);
    expect(out.entries.map((e) => e.path)).toEqual(["questionnaires/Baseline_v2.docx", "questionnaires/Baseline_v2_xlsform.xlsx", "questionnaires/Baseline_v2_codebook.csv"]);
    expect(unzipSync(out.entries[0].data as Uint8Array)["word/document.xml"]).toBeTruthy();
    expect(out.notes).toEqual(['Questionnaire "Follow-up" (version 1) could not be read and was left out.']);
  });
  it("prepares the ethics appendix as lines with go-to instructions", () => {
    const [a] = questionnaireAppendices(rows);
    expect(a).toMatchObject({ title: "Baseline", version: 2, language: "" });
    expect(a.items.slice(0, 3)).toEqual([{ kind: "section", text: "About you" }, { kind: "question", text: "1. What is your age?" }, { kind: "answer", text: "__________ years (0 to 120)" }]);
    expect(a.items).toContainEqual({ kind: "option", text: "No (0)  → Go to Q4" });
    expect(a.items).toContainEqual({ kind: "note", text: "Thank the respondent." });
  });
  it("keeps the wording a questionnaire was saved with", () => {
    const appendix = (definition: unknown) => questionnaireAppendices([{ ...rows[0], definition }])[0].items.map((i) => i.text);
    expect(appendix(def("Baseline"))).toContain("6. How often do you listen to the radio?");
    expect(appendix({ ...def("Baseline"), v: 2 })).toContain("6. How often do you listen to the radio");
  });
});

describe("the tool with a second language and the Word download", () => {
  const tool = INSTRUMENT_BUILDERS.find((b) => b.slug === "questionnaire-builder")!;
  it("offers the Word download and warns about untranslated questions", () => {
    const out = tool.run({}, { title: "T", lang2: "Luganda (lg)", rows: JSON.stringify(FORM) });
    expect(out.docx).toEqual({ label: "Download Word (.docx)", kind: "questionnaire" });
    expect(out.notes![0]).toMatch(/^No Luganda \(lg\) translation yet for questions 3, 4, 5/);
    expect(out.xlsx!.sheets[0].rows[0][3]).toBe("label::Luganda (lg)");
    expect(out.headline!.value).toBe("8");
  });
});
