import { describe, expect, it } from "vitest";
import type { KnownRef } from "@/lib/assistant/citations";
import { buildCompleteUser, completionNodes, endsMidSentence, tailSentences, verifyCompletion, type DraftSource } from "../ai";

const KNOWN: KnownRef[] = [{ id: "ref-1", families: ["Nakato"], year: 2021 }];
const SOURCES: DraftSource[] = [
  { n: 1, kind: "reference", refId: "ref-1", label: "Nakato 2021", text: "Among 300 infants screened in Kampala, the prevalence of retinopathy of prematurity was 18 percent." },
  { n: 2, kind: "pdf", refId: null, label: "Kenya report, PDF page 3", text: "Only 4 of 12 neonatal units had an ophthalmologist." },
];
const BEFORE = "Retinopathy of prematurity is a growing cause of childhood blindness in East Africa.";

describe("where the cursor is", () => {
  it("tells a finished sentence from one stopped mid-way", () => {
    expect(endsMidSentence(BEFORE)).toBe(false);
    expect(endsMidSentence("ROP is common among infants born ")).toBe(true);
    expect(endsMidSentence("as reported (Nakato 2021)")).toBe(false);
    expect(endsMidSentence("")).toBe(false);
  });

  it("keeps the last sentences, starting at a sentence boundary", () => {
    const long = `${"Earlier context sentence here. ".repeat(30)}The final sentence matters.`;
    const tail = tailSentences(long, 120);
    expect(tail.endsWith("The final sentence matters.")).toBe(true);
    expect(tail.startsWith("Earlier context")).toBe(true);
    expect(tail.length).toBeLessThanOrEqual(120);
    expect(tailSentences("  short   text ")).toBe("short text");
  });

  it("asks to finish the sentence when the passage stops mid-way", () => {
    expect(buildCompleteUser("Introduction", "In Kampala, the prevalence of ROP", SOURCES)).toContain("finish that sentence");
    expect(buildCompleteUser("", BEFORE, SOURCES)).toContain("Suggest the next sentence.");
  });
});

describe("checking a suggestion", () => {
  it("keeps a sourced sentence and cites its saved reference", () => {
    const r = verifyCompletion({ text: "In Kampala, 18 percent of screened infants had ROP.", sources: [1] }, SOURCES, KNOWN, BEFORE);
    expect(r.reason).toBeNull();
    expect(r.suggestion).toEqual({ text: "In Kampala, 18 percent of screened infants had ROP.", refIds: ["ref-1"], sourceLabels: ["Nakato 2021"] });
  });

  it("keeps a sentence from an unlinked PDF, with no citation", () => {
    const r = verifyCompletion({ text: "Only 4 of 12 neonatal units had an ophthalmologist.", sources: [2] }, SOURCES, KNOWN, BEFORE);
    expect(r.suggestion).toMatchObject({ refIds: [], sourceLabels: ["Kenya report, PDF page 3"] });
  });

  it("drops empty, unsourced, untraced, invented-citation and repeated suggestions", () => {
    expect(verifyCompletion({ text: "", sources: [] }, SOURCES, KNOWN, BEFORE).suggestion).toBeNull();
    expect(verifyCompletion({ text: "More research is needed.", sources: [] }, SOURCES, KNOWN, BEFORE).reason).toMatch(/did not come from your articles/);
    expect(verifyCompletion({ text: "Prevalence reached 25 percent.", sources: [1] }, SOURCES, KNOWN, BEFORE).reason).toMatch(/25/);
    expect(verifyCompletion({ text: "Prevalence was high.", sources: [7] }, SOURCES, KNOWN, BEFORE).reason).toMatch(/does not exist/);
    expect(verifyCompletion({ text: "Prevalence was high (Smith et al., 2019).", sources: [1] }, SOURCES, KNOWN, BEFORE).reason).toMatch(/not in your library/);
    expect(verifyCompletion({ text: "a growing cause of childhood blindness", sources: [1] }, SOURCES, KNOWN, BEFORE).reason).toMatch(/repeated/);
  });
});

describe("inserting an accepted suggestion", () => {
  it("adds a space and puts the citation before the full stop", () => {
    expect(completionNodes({ text: "In Kampala, 18 percent had ROP.", refIds: ["ref-1"], sourceLabels: [] }, BEFORE)).toEqual([
      { type: "text", text: " In Kampala, 18 percent had ROP " },
      { type: "citation", attrs: { items: [{ id: "ref-1" }] } },
      { type: "text", text: "." },
    ]);
  });

  it("adds no space after a space or before punctuation, and no citation without a saved reference", () => {
    expect(completionNodes({ text: "born before 32 weeks.", refIds: [], sourceLabels: [] }, "infants ")).toEqual([{ type: "text", text: "born before 32 weeks." }]);
    expect(completionNodes({ text: ", mostly in Kampala", refIds: [], sourceLabels: [] }, "in Uganda")).toEqual([{ type: "text", text: ", mostly in Kampala" }]);
    expect(completionNodes({ text: "mostly in Kampala", refIds: ["ref-1"], sourceLabels: [] }, "in Uganda,")).toEqual([
      { type: "text", text: " mostly in Kampala " },
      { type: "citation", attrs: { items: [{ id: "ref-1" }] } },
    ]);
  });
});
