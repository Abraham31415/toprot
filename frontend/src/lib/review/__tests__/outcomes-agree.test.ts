import { describe, expect, it } from "vitest";
import { cleanOutcomes, expandFields, extractionCsvRows, extractionDataset, TEMPLATES, type ExtractedStudy, type ExtractionField } from "../extraction";
import { agreedStart, differences } from "../agree";

const fields: ExtractionField[] = [
  { key: "country", label: "Country", type: "text" },
  { key: "m1", label: "Mean in group 1", type: "number", perOutcome: true, group: "Group 1" },
  { key: "n1", label: "Participants in group 1", type: "integer", perOutcome: true, group: "Group 1" },
];
const outcomes = [{ id: "o1", name: "Visual acuity at 12 months" }, { id: "o2", name: "Central macular thickness" }];

describe("several outcomes per study", () => {
  it("cleans the outcome list, keeping ids and giving new ones", () => {
    expect(cleanOutcomes([{ id: "o2", name: " CMT " }, { id: "", name: "Visual acuity" }, { name: "IOP" }])).toEqual({ ok: true, outcomes: [{ id: "o2", name: "CMT" }, { id: "o1", name: "Visual acuity" }, { id: "o3", name: "IOP" }] });
    expect(cleanOutcomes([{ name: "VA" }, { name: "va" }])).toMatchObject({ ok: false });
    expect(cleanOutcomes([{ name: "" }])).toMatchObject({ ok: false });
  });
  it("repeats result fields for each outcome, after the study's own fields", () => {
    expect(expandFields(fields, outcomes).map((f) => [f.key, f.group ?? ""])).toEqual([
      ["country", ""], ["m1@o1", "Visual acuity at 12 months · Group 1"], ["n1@o1", "Visual acuity at 12 months · Group 1"],
      ["m1@o2", "Central macular thickness · Group 1"], ["n1@o2", "Central macular thickness · Group 1"],
    ]);
    expect(expandFields(fields, [])).toEqual(fields);
  });
  it("makes one dataset row per study and outcome with results", () => {
    const studies: ExtractedStudy[] = [
      { label: "Okello 2021", year: 2021, values: { country: "Uganda", "m1@o1": 0.3, "n1@o1": 40, "m1@o2": 280 } },
      { label: "Namata 2022", year: 2022, values: { country: "Kenya", "m1@o2": 300, "n1@o2": 55 } },
    ];
    const d = extractionDataset(fields, studies, outcomes);
    expect(d.variables.map((v) => v.name)).toEqual(["study", "year", "review_outcome", "country", "m1", "n1"]);
    expect(d.columns[0]).toEqual(["Okello 2021", "Okello 2021", "Namata 2022"]);
    expect(d.columns[2]).toEqual(["Visual acuity at 12 months", "Central macular thickness", "Central macular thickness"]);
    expect(d.columns[3]).toEqual(["Uganda", "Uganda", "Kenya"]);
    expect(d.columns[4]).toEqual([0.3, 280, 300]);
    expect(d.columns[5]).toEqual([40, null, 55]);
    expect(extractionCsvRows(fields, studies, outcomes).header).toEqual(["Study", "Year", "Outcome", "Country", "Mean in group 1", "Participants in group 1"]);
  });
  it("marks the templates' result fields as per outcome", () => {
    expect(TEMPLATES.find((t) => t.id === "continuous")!.fields.filter((f) => f.perOutcome).map((f) => f.key)).toEqual(["outcome", "group1", "m1", "sd1", "n1", "group2", "m2", "sd2", "n2"]);
    expect(TEMPLATES.find((t) => t.id === "characteristics")!.fields.some((f) => f.perOutcome)).toBe(false);
  });
});

describe("two independent extractions", () => {
  const f: ExtractionField[] = [{ key: "n1", label: "N", type: "integer" }, { key: "m1", label: "Mean", type: "number" }, { key: "country", label: "Country", type: "text" }];
  const a = { reviewerId: "a", values: { n1: 40, m1: 1.5, country: "Uganda " } };
  const b = { reviewerId: "b", values: { n1: 42, m1: 1.50, country: "uganda" } };
  it("lists only the fields that differ, numbers compared as numbers and text without case", () => {
    expect(differences(f, [a, b])).toEqual([{ key: "n1", label: "N", values: [{ reviewerId: "a", value: "40" }, { reviewerId: "b", value: "42" }] }]);
    expect(differences(f, [a])).toEqual([]);
    expect(differences(f, [a, { reviewerId: "c", values: { n1: 40, m1: 1.5 } }]).map((d) => d.key)).toEqual(["country"]);
  });
  it("starts the agreed record from the values both share", () => {
    expect(agreedStart(f, [a, b])).toEqual({ m1: "1.5", country: "Uganda" });
  });
});
