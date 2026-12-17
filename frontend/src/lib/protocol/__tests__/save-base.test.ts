import { describe, expect, it } from "vitest";
import { storedValues } from "../save-base";

describe("storedValues", () => {
  const row = { study_title: "COPD eyes", short_title: null, site: "Makerere Lung Institute", anticipated_start_date: null, inclusion_criteria: ["adult"], status: "draft" };

  it("keeps NULL as null instead of the empty string a form shows", () => {
    expect(storedValues(row, ["short_title", "anticipated_start_date"])).toEqual({ short_title: null, anticipated_start_date: null });
  });

  it("returns only the requested fields, as stored", () => {
    expect(storedValues(row, ["study_title", "site", "inclusion_criteria"])).toEqual({
      study_title: "COPD eyes",
      site: "Makerere Lung Institute",
      inclusion_criteria: ["adult"],
    });
  });

  it("treats a field the row does not have as null", () => {
    expect(storedValues(row, ["missing"])).toEqual({ missing: null });
  });
});
