import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { QTYPES, buildQuestionnaire, type QRow, type QType } from "@/lib/builders/questionnaire";
import { importXlsform } from "@/lib/builders/questionnaire-import";
import { redcapDictionary } from "@/lib/builders/redcap";
import { STAGE_LABEL, STAGE_ORDER } from "@/lib/protocol/pathways";
import { FEATURES } from "@/lib/site";
import { HEADING_BLOCKS } from "@/lib/writing/protocol-template";
import { getCalculator } from "../registry";
import { getSeoPage } from "../seo";

// The page at /tools/questionnaire-builder says what the builder makes and where the responses go (./seo.ts). These tests compare what it
// says with the code, so changing the builder without changing the page fails.
const page = getSeoPage("questionnaire-builder")!;
const { after, place } = page.study!;
const tool = getCalculator("questionnaire-builder")!;
const answer = (q: RegExp) => page.faqs.find((f) => q.test(f.q))!.a;
const works = (name: RegExp) => place.worksWith.find((w) => name.test(w.name))!.text;

describe("what the Questionnaire Builder's page says matches the app", () => {
  const built = tool.run({}, Object.fromEntries(tool.fields.map((f) => [f.id, f.default ?? ""])));

  it("names the files that Build makes, and that Build needs a free account", () => {
    expect(tool.requiresAccount).toBe(true);
    expect(answer(/free/)).toContain("Building needs a free account, and so does saving the questionnaire to a project.");
    expect(built.error).toBeUndefined();
    expect(built.docx!.label).toContain("Word (.docx)");
    expect(works(/^Word/)).toContain("in Word");
    expect(built.xlsx!.label).toContain("XLSForm");
    expect(works(/^KoBoToolbox and ODK/)).toContain("XLSForm");
    expect(built.csv!.content.split("\n")[0]).toMatch(/^variable,.*question,type,values/);
    expect(works(/^Codebook/)).toContain("every variable with its question, type and answer codes");
  });

  it("names every answer type the editor offers", () => {
    const words: Record<Exclude<QType, "note">, string> = {
      single: "choose one", multi: "choose all that apply", yesno: "yes or no", integer: "a number", number: "a number", scale: "a rating scale",
      date: "a date", time: "a time", text: "free text", gps: "a GPS location",
    };
    for (const { value, label } of QTYPES) if (value !== "note") expect(page.steps[1], label).toContain(words[value]);
    expect(page.study!.does.find((d) => d.id === "types")!.title).toBe("Ten answer types");
    expect(QTYPES.filter((t) => t.value !== "note")).toHaveLength(10);
  });

  it("explains answer options and skip logic in the words the editor uses", () => {
    const editor = readFileSync(path.resolve(__dirname, "../../../components/tools/questionnaire-editor.tsx"), "utf8");
    const steps = page.steps.join(" ");
    expect(editor).toContain("Answer options (one per line)");
    expect(steps).toContain("write the answer options one per line");
    expect(editor).toContain('"Ask this question"');
    expect(steps).toContain("set 'Ask this question' to question 3 and choose Yes");
  });

  it("points out the wording problems it names", () => {
    const says = (text: string, type: QType = "yesno") => { const r = buildQuestionnaire([{ id: "a", section: "", text, type, options: "", required: "yes", unit: "" } as QRow]); return r.ok ? r.warnings[0] : r.error; };
    expect(page.study!.does.find((d) => d.id === "checks")!.text).toBe("Build points out questions that lead people, ask two things at once or leave out a unit.");
    expect(says("Don't you think the clinic was clean")).toContain("leading question");
    expect(says("Was the clinic clean and were the staff friendly")).toContain("two things at once");
    expect(says("How long did you wait", "integer")).toContain("without a unit");
  });

  it("offers the REDCap data dictionary, in the main language only", () => {
    const redcap = built.extraCsv!.find((f) => /REDCap/.test(f.label))!;
    expect(redcap.label).toContain("REDCap dictionary (.csv)");
    expect(redcap.content).toMatch(/^"?Variable \/ Field Name/);
    for (const t of [works(/^REDCap/), answer(/REDCap/)]) expect(t).toMatch(/data dictionary \(\.csv\).*Project Setup, Data Dictionary/);
    expect(answer(/REDCap/)).toContain("holds the main language only");
    const two = buildQuestionnaire([{ id: "a", section: "", text: "What is your age", text2: "Una umri gani", type: "integer", options: "", required: "yes", unit: "years" } as QRow]);
    if (!two.ok) throw new Error(two.error);
    expect(two.questions[0].text2).toContain("Una umri gani");
    expect(redcapDictionary(two.questions).content).not.toContain("Una umri gani");
  });

  it("can start from the KoBo form a protocol makes, with one question for each variable", () => {
    expect(place.comesIn[0]).toContain("each variable becomes a question to reword");
    // The sheets that service/app/generate/kobo_form.py writes.
    const form = importXlsform({
      survey: [["type", "name", "label"], ["select_one myopia_choices", "myopia", "Myopia"], ["decimal", "age_years", "Age"], ["date", "exam_date", "Date of examination"], ["text", "remarks", "Remarks"]],
      choices: [["list_name", "name", "label"], ["myopia_choices", "0", "No"], ["myopia_choices", "1", "Yes"]],
      settings: [["form_title", "form_id"], ["Myopia among school children", "toprot_v2"]],
    });
    if (!form.ok) throw new Error(form.error);
    expect(form.rows.map((r) => r.text)).toEqual(["Myopia", "Age", "Date of examination", "Remarks"]);
    expect(form.dropped).toEqual([]);
    expect(buildQuestionnaire(form.rows).ok).toBe(true);
  });

  it("belongs to the stage of the project where data is collected, together with Data Studio", () => {
    expect(place.stage).toBe("execution");
    expect(STAGE_ORDER.findIndex((s) => s === place.stage)).toBe(2);
    expect(place.fits).toMatch(new RegExp(`the third stage of a ToProt project, ${STAGE_LABEL.execution}, together with Data Studio`));
  });

  it("goes into the protocol's appendix", () => {
    expect(place.goesOn.join(" ")).toContain("the appendix of your protocol");
    expect(Object.values(HEADING_BLOCKS).some((h) => h?.["Appendix 2: Questionnaires"]?.includes("questionnaires"))).toBe(true);
  });

  it("gives data collectors and double entry to the same plans as /features does", () => {
    const text = FEATURES.find((f) => f.slug === "data-collection")!.details!.join(" ");
    expect(text).toMatch(/Advanced and Teams add data collectors.*double entry/);
    expect(after.plans).toContain("Advanced and Teams add data collectors and double entry");
  });
});
