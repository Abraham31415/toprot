import { describe, expect, it } from "vitest";
import type { DraftResult, DraftSource } from "@/lib/writing/ai";
import { cleanBackground, isAiDraft, textMark } from "../background";
import { checkText, draftToField, fieldInstructions, findQuery, verifyBackgroundCheck } from "../background-ai";

const sources: DraftSource[] = [
  { n: 1, kind: "protocol", refId: null, label: "This study", text: "Title: Glaucoma in Kampala\nSample size 385" },
  { n: 2, kind: "reference", refId: "r1", label: "Tham 2014", text: "Global prevalence of glaucoma was 3.54% in people aged 40-80 years." },
  { n: 3, kind: "pdf", refId: "r2", label: "Kyari 2016, PDF page 4", text: "In Africa the prevalence was 4.79%." },
];
const s = (text: string, labels: string[], refIds: string[], flags: string[] = []) => ({ text, refIds, sourceLabels: labels, flags });

describe("draftToField", () => {
  it("keeps sentences whose figures are in the paper they cite", () => {
    const draft: DraftResult = {
      paragraphs: [[
        s("Glaucoma affected 3.54% of people aged 40-80 years worldwide.", ["Tham 2014"], ["r1"]),
        s("In Africa the prevalence was 4.79%.", ["Kyari 2016, PDF page 4"], ["r2"]),
      ]],
      gaps: ["The prevalence in Uganda"],
    };
    expect(draftToField(draft, sources)).toEqual({
      text: "Glaucoma affected 3.54% of people aged 40-80 years worldwide. In Africa the prevalence was 4.79%.",
      refIds: ["r1", "r2"], leftOut: 0, gaps: ["The prevalence in Uganda"],
      // Each sentence keeps its own paper, so its citation goes inside that sentence.
      cites: [{ s: "Glaucoma affected 3.54% of people aged 40-80 years worldwide.", ids: ["r1"] }, { s: "In Africa the prevalence was 4.79%.", ids: ["r2"] }],
    });
  });
  it("leaves out a figure found only in the study's own details, or in another paper, and flagged sentences", () => {
    const draft: DraftResult = {
      paragraphs: [
        [s("The study needs 385 participants.", ["This study"], [])],
        [s("In Africa the prevalence was 3.54%.", ["Kyari 2016, PDF page 4"], ["r2"])],
        [s("Glaucoma is a leading cause of blindness.", ["Tham 2014"], ["r1"], ["A citation that is not in your library was removed (X)."])],
        [s("Glaucoma is common in 2014 surveys.", ["Tham 2014"], ["r1"])],
      ],
      gaps: [],
    };
    const r = draftToField(draft, sources);
    expect(r.leftOut).toBe(3);
    expect(r.text).toBe("Glaucoma is common in 2014 surveys.");
    expect(r.refIds).toEqual(["r1"]);
  });
});

describe("findQuery and fieldInstructions", () => {
  const place = { country: "Uganda", region: "Eastern Africa" };
  it("builds search words from the title, the field and the place", () => {
    expect(findQuery("Prevalence of glaucoma among adults in Kampala", "burden", "country", place)).toBe("prevalence glaucoma adults kampala burden Uganda");
    expect(findQuery("Prevalence of glaucoma among adults in Kampala", "burden", "region", place)).toBe("prevalence glaucoma adults kampala burden Eastern Africa");
    expect(findQuery("Glaucoma care", "known", "world", place)).toBe("glaucoma care");
  });
  it("names the region and country in what to draft", () => {
    expect(fieldInstructions("burden", place)).toContain("in Eastern Africa");
    expect(fieldInstructions("burden", place)).toContain("in Uganda");
    expect(fieldInstructions("burden", {})).toContain("in the study's country");
  });
});

describe("the AI label", () => {
  it("shows while the drafted text is unchanged and goes once it is edited", () => {
    const text = "Glaucoma is common.";
    const bg = cleanBackground({ known: text, ai: { known: textMark(text), gap: "not valid!", other: "abc" } });
    expect(bg.ai).toEqual({ known: textMark(text) });
    expect(isAiDraft(bg, "known")).toBe(true);
    expect(isAiDraft({ ...bg, known: "  Glaucoma is   common. " }, "known")).toBe(true);
    expect(isAiDraft({ ...bg, known: "Glaucoma is very common." }, "known")).toBe(false);
    expect(isAiDraft({ known: text }, "known")).toBe(false);
  });
});

describe("checking against the objectives", () => {
  const text = checkText({
    objectives: [{ label: "Specific objective 1", description: "To determine the prevalence of glaucoma", question: "What is the prevalence?" }],
    fields: { gap: "No study has measured glaucoma in Kampala.", problem: "", justification: "Results will guide screening." },
  });
  it("puts the objectives and the filled parts in the text", () => {
    expect(text).toContain("Specific objective 1: To determine the prevalence of glaucoma\n  Research question: What is the prevalence?");
    expect(text).toContain("The gap:\nNo study has measured glaucoma in Kampala.");
    expect(text).not.toContain("The problem:");
  });
  it("keeps only quotes found in the protocol text", () => {
    const r = verifyBackgroundCheck({ items: [
      { kind: "unclear_use", issue: "Say who will use the results.", quote: "Results will guide screening." },
      { kind: "not_addressed", issue: "The gap names Kampala but no objective does.", quote: "invented words" },
      { kind: "mismatch", issue: "  ", quote: null },
    ] }, text);
    expect(r.items).toEqual([
      { kind: "unclear_use", issue: "Say who will use the results.", quote: "Results will guide screening." },
      { kind: "not_addressed", issue: "The gap names Kampala but no objective does.", quote: null },
    ]);
    expect(r.dropped).toBe(2);
  });
});
