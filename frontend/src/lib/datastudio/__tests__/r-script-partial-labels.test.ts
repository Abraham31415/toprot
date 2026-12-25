// Regression (data audit, Dec 2026): the "R script with CSV" export turns every variable with value labels into factor(x, levels = <labelled codes>). In R, any
// value not among the levels becomes NA, so a numeric variable that labels only some codes (age with 99 = "Refused", a 0-10 pain
// score that labels only its ends, as SPSS files often do) loses all its other values when the script is run.
import { describe, expect, it } from "vitest";
import { rScript } from "@/lib/datastudio/write/scripts";
import type { Dataset } from "@/lib/datastudio/types";

const d: Dataset = {
  variables: [
    { name: "age", type: "numeric", measure: "scale", valueLabels: { "99": "Refused" }, missingCodes: [99] },
    { name: "pain", type: "numeric", measure: "ordinal", valueLabels: { "0": "No pain", "10": "Worst pain" } },
  ],
  columns: [[34, 61, 99], [0, 4, 10]],
};

describe("R script export", () => {
  it("does not turn partially labelled numeric variables into factors that drop unlabelled values", () => {
    const script = rScript(d, "x.csv", "Test");
    // Each line below would set age 34 and 61, and pain 4, to NA in R.
    expect(script).not.toMatch(/df\[\["age"\]\] <- factor\(df\[\["age"\]\], levels = c\(99\)/);
    expect(script).not.toMatch(/df\[\["pain"\]\] <- factor\(df\[\["pain"\]\], levels = c\(0, 10\)/);
  });
  it("keeps the codes with their labels as an attribute, and still makes a factor when every value is labelled", () => {
    const script = rScript({ ...d, variables: [...d.variables, { name: "sex", type: "numeric", measure: "nominal", valueLabels: { "1": "Male", "2": "Female" } }], columns: [...d.columns, [1, 2, null]] }, "x.csv", "Test");
    expect(script).toContain(`attr(df[["pain"]], "labels") <- setNames(c(0, 10), c("No pain", "Worst pain"))`);
    expect(script).toContain(`df[["sex"]] <- factor(df[["sex"]], levels = c(1, 2), labels = c("Male", "Female"))`);
    // age's only labelled code is a missing code, so every value left is unlabelled: no factor.
    expect(script).not.toMatch(/df\[\["age"\]\] <- factor/);
  });
});
