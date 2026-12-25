// Regression (data audit, Dec 2026): Stata names are cut to 32 characters and clashes get _1, _2 ... A questionnaire's "choose all that apply" columns differ only
// in their last characters (the option code), so q4_..._1, q4_..._2, q4_..._3 become q4_..., q4_..._1, q4_..._2: the Stata
// variable ending _1 holds option 2, the one ending _2 holds option 3. Same names in the .dta export and in the do-file's CSV.
import { describe, expect, it } from "vitest";
import { buildQuestionnaire, type QRow } from "@/lib/builders/questionnaire";
import { responsesToDataset } from "@/lib/data-collection/to-dataset";
import { stataNames } from "@/lib/datastudio/write/scripts";

const row = (r: Partial<QRow>): QRow => ({ section: "", text: "", type: "text", options: "", required: "yes", unit: "", ...r });

describe("Stata names for multi-select option columns", () => {
  it("a shortened name still ends with its own option code", () => {
    const b = buildQuestionnaire([row({ text: "Which eye symptoms do you have now", type: "multi", options: "Pain; Redness; Itching" })]);
    if (!b.ok) throw new Error(b.error);
    const { dataset } = responsesToDataset(b.questions, [{ record_number: 1, created_at: "2026-12-01T10:00:00Z", source: "team", answers: {} }]);
    const opts = dataset.variables.map((v, j) => ({ v, j })).filter(({ v }) => /_\d+$/.test(v.name) && v.name.startsWith("q1_"));
    const names = stataNames(dataset).names;
    for (const { v, j } of opts) {
      const code = v.name.match(/_(\d+)$/)![1];
      expect(names[j].length).toBeLessThanOrEqual(32);
      expect(names[j].endsWith(`_${code}`)).toBe(true);
    }
  });
  it("keeps the code when a clash counter is needed, and leaves short names alone", () => {
    const long = "q4_which_eye_drops_do_you_use_now_at_home";
    const d = { variables: [`${long}_extra_1`, `${long}_other_1`, "Age", "age"].map((name) => ({ name, type: "numeric" as const, measure: "scale" as const })), columns: [[], [], [], []] };
    const names = stataNames(d).names;
    expect(names[0]).toMatch(/_1$/);
    expect(names[1]).toMatch(/_1_1$/);
    expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(4);
    expect(names.every((n) => n.length <= 32)).toBe(true);
    expect(names.slice(2)).toEqual(["Age", "age_1"]);
  });
});
