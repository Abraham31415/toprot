import { describe, expect, it } from "vitest";
import type { Passage } from "@/lib/pdf/qa";
import type { ExtractionField } from "../extraction";
import { checkFill, fillSchema, fillSystem, numbersIn } from "../extraction-fill";

const fields: ExtractionField[] = [
  { key: "country", label: "Country", type: "text" },
  { key: "sample_size", label: "Sample size", type: "integer" },
  { key: "mean_age", label: "Mean age", type: "number" },
  { key: "design", label: "Study design", type: "choice", options: ["Cohort", "Cross-sectional"] },
  { key: "blinded", label: "Assessors blinded", type: "yes_no" },
];
const passages: Passage[] = [
  { n: 1, documentId: "d", title: "Paper", page: 2, text: "We conducted a cross-sectional study in Kampala, Uganda, enrolling 1,248 adults with diabetes." },
  { n: 2, documentId: "d", title: "Paper", page: 4, text: "The mean age was 54.6 years (SD 11.2). Graders were masked to clinical details." },
];
const v = (field: string, value: string, excerpt: number, quote: string) => ({ field, value, excerpt, quote });

describe("numbers in text", () => {
  it("reads thousands separators, decimals and minus signs", () => {
    expect(numbersIn("n = 1,248 and 54.6, change −3 and 12·5")).toEqual([1248, 54.6, -3, 12.5]);
  });
});

describe("checking proposals", () => {
  it("keeps values whose words are in the PDF and that fit the field", () => {
    const r = checkFill({ values: [
      v("country", "Uganda", 1, "in Kampala, Uganda"),
      v("sample_size", "1248", 1, "enrolling 1,248 adults"),
      v("mean_age", "54.6", 2, "The mean age was 54.6 years"),
      v("design", "cross-sectional", 1, "a cross-sectional study"),
      v("blinded", "Yes", 2, "Graders were masked to clinical details"),
    ] }, fields, passages);
    expect(r.dropped).toBe(0);
    expect(r.proposals.map((p) => [p.field, p.value, p.page])).toEqual([["country", "Uganda", 2], ["sample_size", 1248, 2], ["mean_age", 54.6, 4], ["design", "Cross-sectional", 2], ["blinded", "yes", 4]]);
  });
  it("drops a quote that is not in the PDF, a number not in its quote, a fraction for a whole number and an unknown choice", () => {
    const r = checkFill({ values: [
      v("country", "Kenya", 1, "in Nairobi, Kenya"),
      v("sample_size", "1250", 1, "enrolling 1,248 adults"),
      v("mean_age", "55", 2, "The mean age was 54.6 years"),
      v("design", "Case series", 1, "a cross-sectional study"),
    ] }, fields, passages);
    expect(r.proposals).toEqual([]);
    expect(r.dropped).toBe(4);
    expect(checkFill({ values: [v("sample_size", "54.6", 2, "The mean age was 54.6 years")] }, fields, passages).proposals).toEqual([]);
  });
  it("finds a quote in another excerpt when the cited one is wrong, and keeps one value per field", () => {
    const r = checkFill({ values: [v("mean_age", "54.6", 1, "The mean age was 54.6 years"), v("mean_age", "11.2", 2, "SD 11.2")] }, fields, passages);
    expect(r.proposals).toEqual([{ field: "mean_age", label: "Mean age", value: 54.6, quote: "The mean age was 54.6 years", page: 4 }]);
    expect(r.dropped).toBe(1);
  });
  it("tells the model each field's type and choices, and accepts only the form's keys", () => {
    const sys = fillSystem(fields);
    expect(sys).toContain("- design: Study design (one of: Cohort | Cross-sectional)");
    expect(sys).toContain("never calculate a value the paper does not state");
    expect(fillSchema(fields).safeParse({ values: [{ field: "nope", value: "x", excerpt: 1, quote: "x" }] }).success).toBe(false);
  });
});
