import { describe, expect, it } from "vitest";
import { buildQuestionnaire, type QRow } from "../questionnaire";
import { REDCAP_HEAD, redcapDictionary, redcapRows } from "../redcap";

const rows: QRow[] = [
  { id: "smoke", section: "Habits", text: "Do you smoke", type: "yesno", options: "", required: "yes", unit: "", dk: "yes" },
  { id: "packs", section: "Habits", text: "Packs a day", type: "integer", options: "", required: "yes", unit: "packs", min: "1", max: "10", showIfId: "smoke", showIfValue: "Yes" },
  { id: "sym", section: "Health", text: "Symptoms | today", type: "multi", options: "Cough; Fever", required: "no", unit: "", other: "yes" },
  { id: "when", section: "Health", text: "Which symptom first", type: "single", options: "Cough; Fever", required: "yes", unit: "", showIfId: "sym", showIfValue: "Fever" },
  { id: "note", section: "Health", text: "Thank the respondent", type: "note", options: "", required: "no", unit: "" },
  { id: "where", section: "Place", text: "Location", type: "gps", options: "", required: "yes", unit: "" },
  { id: "day", section: "Place", text: "Visit date", type: "date", options: "", required: "yes", unit: "" },
];
const built = buildQuestionnaire(rows);
if (!built.ok) throw new Error(built.error);
const qs = built.questions;

describe("REDCap data dictionary", () => {
  const out = redcapRows(qs, "Clinic survey");
  const by = (name: string) => out.find((r) => r[0] === name)!;

  it("starts with the record id, on one form named after the title", () => {
    expect(out[0].slice(0, 5)).toEqual(["record_id", "clinic_survey", "", "text", "Record ID"]);
    expect(out.every((r) => r.length === REDCAP_HEAD.length && r[1] === "clinic_survey")).toBe(true);
  });

  it("keeps the builder's variable names, codes, ranges and skip logic", () => {
    const smoke = by(qs[0].variable);
    expect(smoke[2]).toBe("Habits");
    expect(smoke[3]).toBe("radio");
    expect(smoke[5]).toBe("1, Yes | 0, No | 88, Don't know");
    expect(smoke[12]).toBe("y");
    const packs = by(qs[1].variable);
    expect(packs.slice(3, 10)).toEqual(["text", "Packs a day?", "", "packs", "integer", "1", "10"]);
    expect(packs[11]).toBe(`[${qs[0].variable}] = '1'`);
    const sym = by(qs[2].variable);
    expect(sym[3]).toBe("checkbox");
    expect(sym[4]).toBe("Symptoms / today?");
    expect(sym[5]).toBe("1, Cough | 2, Fever | 96, Other, please specify");
    expect(by(`${qs[2].variable}_other`)[11]).toBe(`[${qs[2].variable}(96)] = '1'`);
    expect(by(qs[3].variable)[11]).toBe(`[${qs[2].variable}(2)] = '1'`);
  });

  it("writes notes as descriptive text, GPS as four number fields and dates as day-month-year", () => {
    expect(by(qs[4].variable)[3]).toBe("descriptive");
    const gps = out.filter((r) => r[0].startsWith(qs[5].variable));
    expect(gps.map((r) => r[7])).toEqual(["number", "number", "number", "number"]);
    expect(by(qs[6].variable)[7]).toBe("date_dmy");
  });

  it("downloads as a CSV with the REDCap headings", () => {
    const f = redcapDictionary(qs, "Clinic survey");
    expect(f.filename).toBe("clinic_survey_redcap_dictionary.csv");
    expect(f.content.split("\n")[0]).toContain("Variable / Field Name,Form Name");
  });
});
