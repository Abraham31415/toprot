import { describe, expect, it } from "vitest";
import type { QRow } from "@/lib/builders/questionnaire";
import { questionsOf, toRecord } from "../entry";
import { responsesToDataset } from "../to-dataset";

const rows: QRow[] = [
  { id: "smoke", section: "", text: "Do you smoke", type: "yesno", options: "", required: "yes", unit: "", dk: "yes" },
  { id: "packs", section: "", text: "Packs a day", type: "integer", options: "", required: "yes", unit: "packs", min: "1", max: "10", showIfId: "smoke", showIfValue: "Yes" },
  { id: "sym", section: "", text: "Symptoms", type: "multi", options: "Cough; Fever", required: "no", unit: "" },
  { id: "staff", section: "", text: "Staff were kind", type: "scale", options: "", required: "yes", unit: "", scale: "agreement", points: "5" },
  { id: "day", section: "", text: "Visit date", type: "date", options: "", required: "yes", unit: "" },
  { id: "where", section: "", text: "Location", type: "gps", options: "", required: "no", unit: "" },
];
const qs = questionsOf({ rows })!;
const [smoke, packs, sym, staff, day] = qs;

describe("responses to a dataset", () => {
  const r1 = { record_number: 2, created_at: "2026-12-02T10:00:00Z", source: "public", answers: toRecord(qs, { smoke: "0", sym: ["1"], staff: "4", day: "2026-12-01" }, {}) };
  const r2 = { record_number: 1, created_at: "2026-12-01T09:00:00Z", source: "team", answers: { ...toRecord(qs, { smoke: "1", packs: "3", staff: "2", day: "2026-11-30" }, {}), q9_old: "x" } };
  const { dataset, extraColumns } = responsesToDataset(qs, [r1, r2]);
  const col = (name: string) => dataset.columns[dataset.variables.findIndex((v) => v.name === name)];
  const v = (name: string) => dataset.variables.find((x) => x.name === name)!;

  it("has one row per response in record order, and the codebook's columns", () => {
    expect(col("record_id")).toEqual([1, 2]);
    expect(col("entered_on")).toEqual(["2026-12-01", "2026-12-02"]);
    expect(col("source")).toEqual(["team", "public"]);
    expect(col(smoke.variable)).toEqual([1, 0]);
    expect(col(packs.variable)).toEqual([3, null]);
    expect(col(`${sym.variable}_1`)).toEqual([null, 1]);
    expect(col(day.variable)).toEqual(["2026-11-30", "2026-12-01"]);
    expect(dataset.variables.some((x) => x.name.startsWith(qs[5].variable))).toBe(false);
  });

  it("carries labels, value labels, ranges and Don't know as missing", () => {
    expect(v(smoke.variable)).toMatchObject({ type: "numeric", measure: "nominal", valueLabels: { "1": "Yes", "0": "No", "88": "Don't know" }, missingCodes: [88] });
    expect(v(packs.variable)).toMatchObject({ type: "numeric", measure: "scale", validMin: 1, validMax: 10 });
    expect(v(staff.variable).measure).toBe("ordinal");
    expect(v(day.variable).type).toBe("date");
    expect(v("record_id").role).toBe("id");
  });

  it("keeps values from an earlier version as extra columns", () => {
    expect(extraColumns).toEqual(["q9_old"]);
    expect(col("q9_old")).toEqual(["x", null]);
  });
});
