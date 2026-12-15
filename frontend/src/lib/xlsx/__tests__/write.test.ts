import { describe, expect, it } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { buildXlsx, colName } from "../write";
import { readXlsx } from "../../datastudio/parse/xlsx";
import { INSTRUMENT_BUILDERS } from "../../tools/builders-instruments";

describe("xlsx writer", () => {
  it("names columns past Z", () => {
    expect([0, 25, 26, 27, 51, 52, 701, 702].map(colName)).toEqual(["A", "Z", "AA", "AB", "AZ", "BA", "ZZ", "AAA"]);
  });
  it("writes a zip with the parts Excel, openpyxl and KoBoToolbox expect", () => {
    const files = unzipSync(buildXlsx([{ name: "survey", rows: [["type", "name"], ["text", "q1"]] }, { name: "choices", rows: [["list_name"]] }]));
    expect(Object.keys(files)[0]).toBe("[Content_Types].xml");
    expect(Object.keys(files).sort()).toEqual(["[Content_Types].xml", "_rels/.rels", "xl/_rels/workbook.xml.rels", "xl/sharedStrings.xml", "xl/styles.xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml", "xl/worksheets/sheet2.xml"].sort());
    const wb = strFromU8(files["xl/workbook.xml"]);
    expect(wb).toContain('<sheet name="survey" sheetId="1" r:id="rId1"/>');
    expect(wb).toContain('<sheet name="choices" sheetId="2" r:id="rId2"/>');
    expect(strFromU8(files["[Content_Types].xml"])).toContain('PartName="/xl/worksheets/sheet2.xml"');
  });
  it("reads back text, numbers, empty cells and characters that need escaping", async () => {
    const bytes = buildXlsx([{ name: "Data", rows: [["a & b", "<c>", 3.5], ["", null, 'say "hi"'], ["bad\u0001char"]] }]);
    const { sheets, sheet } = await readXlsx(bytes);
    expect(sheets).toEqual(["Data"]);
    expect(sheet.rows[0]).toEqual(["a & b", "<c>", 3.5]);
    expect(sheet.rows[1][2]).toBe('say "hi"');
    expect(sheet.rows[1][0] ?? null).toBeNull();
    expect(sheet.rows[2][0]).toBe("badchar");
  });
  it("makes sheet names valid and unique", async () => {
    const { sheets } = await readXlsx(buildXlsx([{ name: "a/b", rows: [] }, { name: "A b", rows: [] }, { name: "", rows: [] }]));
    expect(sheets).toEqual(["a b", "A b_2", "Sheet3"]);
  });
  it("refuses an empty workbook", () => {
    expect(() => buildXlsx([])).toThrow();
  });
});

describe("the Questionnaire Builder's XLSForm download", () => {
  const tool = INSTRUMENT_BUILDERS.find((b) => b.slug === "questionnaire-builder")!;
  const out = tool.run({}, Object.fromEntries(tool.fields.map((f) => [f.id, f.default])));
  const bytes = buildXlsx(out.xlsx!.sheets);
  it("unzips to survey, choices and settings sheets", async () => {
    expect(Object.keys(unzipSync(bytes))).toContain("xl/worksheets/sheet3.xml");
    const first = await readXlsx(bytes);
    expect(first.sheets).toEqual(["survey", "choices", "settings"]);
  });
  it("has the expected rows on each sheet", async () => {
    const survey = (await readXlsx(bytes, "survey")).sheet.rows;
    expect(survey[0]).toEqual(["type", "name", "label", "required", "relevant", "constraint", "constraint_message", "hint"]);
    expect(survey.map((r) => r[0])).toEqual(["type", "begin_group", "integer", "select_one q2_what_is_your_sex", "end_group", "begin_group", "select_one q3_have_you_had_diarrhoea_in_the", "integer", "select_one q5_the_clinic_staff_explained_my_treatme", "end_group"]);
    expect(survey[2].slice(0, 7)).toEqual(["integer", "q1_what_is_your_age", "What is your age?", "yes", null, ". >= 0 and . <= 120", "Enter a whole number from 0 to 120 years."]);
    expect(survey[7][4]).toBe("${q3_have_you_had_diarrhoea_in_the} = '1'");
    const choices = (await readXlsx(bytes, "choices")).sheet.rows;
    expect(choices[0]).toEqual(["list_name", "name", "label"]);
    expect(choices.filter((r) => r[0] === "q2_what_is_your_sex")).toEqual([["q2_what_is_your_sex", "1", "Female"], ["q2_what_is_your_sex", "2", "Male"]]);
    expect(choices.filter((r) => r[0] === "q5_the_clinic_staff_explained_my_treatme")).toHaveLength(5);
    const settings = (await readXlsx(bytes, "settings")).sheet.rows;
    expect(settings).toEqual([["form_title", "form_id"], ["Diarrhoea and clinic care survey", "diarrhoea_and_clinic_care_survey"]]);
  });
});
