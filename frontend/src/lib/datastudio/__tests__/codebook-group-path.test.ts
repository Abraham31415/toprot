// Regression (data audit, Dec 2026): "Labels from a codebook" matches a Kobo/ODK column with a group path by the header's last "/" segment. For a
// "choose all that apply" option column that segment is the bare option code ("1"), which codebookFromQuestions also registers
// as a name, so the column gets the label of whichever multi question came first.
import { describe, expect, it } from "vitest";
import { buildQuestionnaire, type QRow } from "@/lib/builders/questionnaire";
import { codebookFromQuestions, labelOps } from "@/lib/datastudio/codebook";
import { parseFile } from "@/lib/datastudio/parse";

const row = (r: Partial<QRow>): QRow => ({ section: "", text: "", type: "text", options: "", required: "yes", unit: "", ...r });

describe("codebook labels for group-path multi-select columns", () => {
  it("labels section_1/q3_.../1 with question 3's option, not question 1's", async () => {
    const built = buildQuestionnaire([
      row({ section: "Symptoms", text: "Which eye symptoms do you have", type: "multi", options: "Pain; Redness" }),
      row({ section: "Symptoms", text: "Age in years", type: "integer", unit: "years" }),
      row({ section: "Symptoms", text: "Which drops do you use", type: "multi", options: "Timolol; Latanoprost" }),
    ]);
    if (!built.ok) throw new Error(built.error);
    const q3 = built.questions[2];
    // A KoBoToolbox export with "include groups in headers" (and XML values) as the builder's own XLSForm makes it.
    const header = `section_1/${q3.variable}/1`;
    const csv = `${header}\n1\n0\n`;
    const d = (await parseFile(new TextEncoder().encode(csv), "kobo.csv")).dataset;
    const { ops } = labelOps(d, codebookFromQuestions(built.questions));
    const patch = (ops[0] as { patch: { label?: string } } | undefined)?.patch;
    // Either it is matched to question 3's first option, or left alone; it must never get question 1's label.
    expect(patch?.label ?? "").not.toMatch(/eye symptoms/);
  });
});
