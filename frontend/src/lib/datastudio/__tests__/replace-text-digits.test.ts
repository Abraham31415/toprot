// Regression (data audit, Dec 2026): Clean > Replace values reads both boxes with val(), which turns "1" into the number 1 (clean-panel.tsx). transform.ts then
// refuses any number as the replacement in a text variable, so replacing text with a code ("Male" -> "1", "N/A" -> "0", "Kampala"
// -> "01") always fails with "does not match the type". The same happens for Impute with a fixed value in a text variable.
import { describe, expect, it } from "vitest";
import { apply } from "@/lib/datastudio/transform";
import type { Dataset } from "@/lib/datastudio/types";

const d: Dataset = { variables: [{ name: "sex", type: "string", measure: "nominal" }], columns: [["Male", "Female", null]] };
// What clean-panel.tsx sends for the boxes "Male" and "1".
const val = (s: string) => (s.trim() === "" ? null : Number.isFinite(Number(s)) ? Number(s) : s);

describe("Replace values in a text variable", () => {
  it("replaces text with a number-like text value as the panel sends it", () => {
    const r = apply(d, { op: "replace", name: "sex", find: val("Male"), replace: val("1") });
    expect(r.dataset.columns[0]).toEqual(["1", "Female", null]);
  });
  it("imputes a number-like fixed value into a text variable", () => {
    const r = apply(d, { op: "impute", name: "sex", method: "constant", value: val("9"), flag: true });
    expect(r.dataset.columns[0]).toEqual(["Male", "Female", "9"]);
  });
  it("still refuses text as the replacement in a numeric variable", () => {
    const num: Dataset = { variables: [{ name: "age", type: "numeric", measure: "scale" }], columns: [[34, 99]] };
    expect(() => apply(num, { op: "replace", name: "age", find: 99, replace: "unknown" })).toThrow(/does not match the type/);
  });
});
