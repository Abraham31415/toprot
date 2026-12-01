import { describe, expect, it } from "vitest";
import { mappingValid, suggestMappings, type MapDataset, type MapVar } from "../mapping";

const vars: MapVar[] = [
  { slug: "age_years", name: "Age (years)", type: "continuous", role: "covariate" },
  { slug: "smoking", name: "Current smoker", type: "binary", role: "exposure" },
  { slug: "death", name: "Death", type: "binary", role: "outcome" },
];
const datasets: MapDataset[] = [
  { id: "d1", name: "Baseline", columns: [{ name: "Age-Years", type: "numeric" }, { name: "currentSmoker", type: "string" }] },
  { id: "d2", name: "Follow-up", columns: [{ name: "death", type: "numeric" }, { name: "age_years", type: "numeric" }] },
];

describe("suggesting protocol-to-dataset links", () => {
  it("matches a column to the slug or the variable name, ignoring case and punctuation", () => {
    const s = suggestMappings(vars, datasets);
    expect(s.get("age_years")).toEqual({ datasetId: "d1", column: "Age-Years", reason: "name" });
    expect(s.get("smoking")).toEqual({ datasetId: "d1", column: "currentSmoker", reason: "label" });
    expect(s.get("death")).toEqual({ datasetId: "d2", column: "death", reason: "name" });
  });

  it("suggests nothing when no column matches", () => {
    expect(suggestMappings([{ slug: "bmi", name: "Body mass index", type: "continuous", role: "covariate" }], datasets).size).toBe(0);
    expect(suggestMappings(vars, []).size).toBe(0);
  });
});

describe("checking a saved link", () => {
  it("is valid only while the column exists in the dataset's current version", () => {
    expect(mappingValid({ datasetId: "d2", column: "death" }, datasets)).toBe(true);
    expect(mappingValid({ datasetId: "d1", column: "death" }, datasets)).toBe(false);
    expect(mappingValid({ datasetId: "gone", column: "death" }, datasets)).toBe(false);
  });
});
