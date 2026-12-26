import { describe, expect, it } from "vitest";
import type { Passage } from "@/lib/pdf/qa";
import { buildFtUser, findQuote, FT_SYSTEM, verifyFullText, type FtModelOutput } from "../fulltext-suggest";
import { toolById } from "../rob";
import { buildRobUser, robQuestions, verifyRob } from "../rob-suggest";
import { FULL_TEXT_REASONS } from "../prisma";
import type { Criterion } from "../suggest";

const passages: Passage[] = [
  { n: 1, documentId: "d", title: "Spectacles trial", page: 1, text: "We enrolled 312 children aged 6 to 15 years attending public primary schools in Kampala." },
  { n: 2, documentId: "d", title: "Spectacles trial", page: 4, text: "Allocation used sealed opaque envelopes prepared by an independent statistician before recruitment began." },
  { n: 3, documentId: "d", title: "Spectacles trial", page: 6, text: "Outcome assessors were not told which group each child was in when measuring visual acuity." },
];
const criteria: Criterion[] = [
  { id: "I1", kind: "inclusion", text: "School children aged 5 to 18" },
  { id: "E1", kind: "exclusion", text: "Adults only" },
];
const ft = (o: Partial<FtModelOutput>): FtModelOutput => ({ suggestion: "include", criteria: ["I1"], exclusion_reason: "", reason: "Children in schools (I1).", quote: "enrolled 312 children aged 6 to 15 years", excerpt: 1, ...o });

describe("full-text suggestions", () => {
  it("keeps an include whose criteria and quote hold up, with the PDF's own words and page", () => {
    const s = verifyFullText(ft({ quote: "allocation used sealed opaque envelopes prepared by an independent", excerpt: 1 }), criteria, passages);
    expect(s).toMatchObject({ suggestion: "include", criteria: ["I1"], page: 4, quote: "Allocation used sealed opaque envelopes prepared by an independent" });
  });
  it("shows a suggestion as unsure when its quote is not in the PDF or its criteria do not fit", () => {
    expect(verifyFullText(ft({ quote: "We enrolled 500 adults in a factory" }), criteria, passages)).toMatchObject({ suggestion: "unsure", downgradedFrom: "include", quote: null });
    expect(verifyFullText(ft({ criteria: ["E1"] }), criteria, passages)).toMatchObject({ suggestion: "unsure", downgradedFrom: "include" });
    expect(verifyFullText(ft({ suggestion: "exclude", criteria: ["I1"], exclusion_reason: "" }), criteria, passages)).toMatchObject({ suggestion: "unsure", excludeReason: null });
    expect(verifyFullText(ft({ criteria: ["I9"] }), criteria, passages).criteria).toEqual([]);
  });
  it("keeps an exclusion with its PRISMA reason", () => {
    const s = verifyFullText(ft({ suggestion: "exclude", criteria: ["I1"], exclusion_reason: "Wrong population", reason: "Ages differ." }), criteria, passages);
    expect(s).toMatchObject({ suggestion: "exclude", excludeReason: "Wrong population" });
    expect(FT_SYSTEM).toContain(FULL_TEXT_REASONS[0]);
  });
  it("sends the criteria and the excerpts with their pages, the paper marked as untrusted", () => {
    const u = buildFtUser(criteria, { label: "Okello 2021", title: "Spectacles trial" }, passages);
    expect(u).toContain("I1 (inclusion): School children aged 5 to 18");
    expect(u).toContain("(PDF page 4)");
    expect(findQuote("", passages)).toBeNull();
  });
});

describe("risk-of-bias suggestions", () => {
  it("asks every question of each kind of tool with the answers it offers", () => {
    const rob2 = robQuestions(toolById("rob2")!);
    expect(rob2.map((q) => q.key)).toEqual(["d1", "d2", "d3", "d4", "d5"]);
    expect(rob2[0].options.map((o) => o.id)).toEqual(["low", "some", "high"]);
    const robins = robQuestions(toolById("robins_i")!);
    expect(robins[0].noInfo).toEqual(["ni"]);
    const nos = robQuestions(toolById("nos_cross_sectional")!);
    expect(nos.find((q) => q.key === "s1")!.options).toHaveLength(4);
    expect(nos.find((q) => q.key === "s1")!.noInfo).toEqual(["d"]);
    const jbi = robQuestions(toolById("jbi_prevalence")!);
    expect(jbi).toHaveLength(9);
    expect(jbi[0].noInfo.sort()).toEqual(["na", "unclear"]);
    expect(buildRobUser(rob2, { label: "Okello 2021", title: "Spectacles trial", outcome: "Visual acuity" }, passages)).toContain("[d1] D1 Randomisation process");
  });
  it("keeps answers the tool offers, checks each quote, and lets a no-information answer stand without one", () => {
    const tool = toolById("robins_i")!;
    const qs = robQuestions(tool);
    const out = verifyRob({ answers: [
      { key: "d6", choice: "low", reason: "Assessors were blinded.", quote: "Outcome assessors were not told which group each child was in", excerpt: 3 },
      { key: "d1", choice: "serious", reason: "Confounding not addressed.", quote: "We adjusted for nothing at all in this analysis", excerpt: 2 },
      { key: "d5", choice: "ni", reason: "Missing data not reported.", quote: "", excerpt: 0 },
      { key: "d2", choice: "made_up", reason: "x", quote: "", excerpt: 0 },
      { key: "d9", choice: "low", reason: "x", quote: "", excerpt: 0 },
      { key: "d6", choice: "high", reason: "repeat", quote: "", excerpt: 0 },
    ] }, qs, passages);
    expect(out.map((s) => s.key)).toEqual(["d1", "d5", "d6"]);
    expect(out.find((s) => s.key === "d6")).toMatchObject({ choice: "low", page: 6, supported: true });
    expect(out.find((s) => s.key === "d1")).toMatchObject({ choice: "serious", quote: null, supported: false });
    expect(out.find((s) => s.key === "d5")).toMatchObject({ choice: "ni", quote: null, supported: true });
  });
});
