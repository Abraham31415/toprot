import { describe, expect, it } from "vitest";
import { CALCULATORS, getCalculator } from "@/lib/tools/registry";
import { PICK_SYSTEM, catalogueText, checkInput, readPick } from "@/lib/tools/ai/pick";
import { canExplain, canJustify, looksLikeQuestion, readPrefillNote } from "@/lib/tools/ai/prefill";

describe("the tool list AI picks from", () => {
  it("names every calculator once and lists only number and choice inputs", () => {
    const text = catalogueText();
    for (const c of CALCULATORS) expect(text).toContain(`- ${c.slug}: ${c.name}.`);
    expect(text).not.toMatch(/ to ;|to \)/);
    const two = text.split("\n").find((l) => l.startsWith("- sample-size-two-proportions:"))!;
    expect(two).toContain("p1 (Proportion in group 1; 0.001 to 0.999)");
    // Stays small enough to send with every question.
    expect((PICK_SYSTEM + text).length).toBeLessThan(24_000);
  });
});

describe("reading the pick", () => {
  it("keeps only the inputs the calculator has, in range, and shows them as they will be filled", () => {
    const p = readPick({
      slug: "sample-size-two-proportions", reason: "You compare a yes/no outcome between two groups.",
      inputs: [{ id: "p1", value: "0.30" }, { id: "p2", value: "1.5" }, { id: "power", value: "0.9" }, { id: "nope", value: "1" }, { id: "p1", value: "0.5" }],
      missing: ["the proportion in the control group"],
    });
    expect(p).toMatchObject({ kind: "tool", slug: "sample-size-two-proportions", href: "/tools/sample-size-two-proportions", inputs: { p1: "0.3", power: "0.9" } });
    if (p.kind !== "tool") throw new Error();
    expect(p.filled.map((f) => f.id)).toEqual(["p1", "power"]);
    expect(p.missing).toEqual(["the proportion in the control group"]);
  });
  it("sends a hub calculator to its public address", () => {
    const p = readPick({ slug: "sample-size-proportion", reason: "x", inputs: [{ id: "p", value: "0.2" }], missing: [] });
    expect(p).toMatchObject({ kind: "tool", href: "/tools/sample-size-calculator" });
  });
  it("treats an unknown tool or none as no pick", () => {
    expect(readPick({ slug: "made-up", reason: "", inputs: [], missing: [] })).toMatchObject({ kind: "none" });
    expect(readPick({ slug: "none", reason: "This needs qualitative methods.", inputs: [], missing: [] })).toEqual({ kind: "none", reason: "This needs qualitative methods." });
  });
  it("checks each value against its field", () => {
    const c = getCalculator("sample-size-matched-case-control")!;
    const m = c.fields.find((f) => f.id === "m")!;
    expect(checkInput(m, "2")).toBe("2");
    expect(checkInput(m, "2.5")).toBeNull();
    expect(checkInput(m, "30%")).toBeNull();
    const pre = getCalculator("sample-size-pre-post")!.fields.find((f) => f.id === "analysis")!;
    expect(checkInput(pre, "ancova")).toBe("ancova");
    expect(checkInput(pre, "regression")).toBeNull();
  });
});

describe("when AI is offered", () => {
  it("offers it for a description, not a tool's name", () => {
    expect(looksLikeQuestion("odds ratio", 7)).toBe(false);
    expect(looksLikeQuestion("compare retinopathy prevalence between two clinics", 0)).toBe(true);
    expect(looksLikeQuestion("cataract surgery", 0)).toBe(true);
    expect(looksLikeQuestion("anova", 0)).toBe(false);
  });
  it("explains computed results only, and writes a paragraph only for a sample size", () => {
    expect(canJustify(getCalculator("sample-size-two-proportions")!)).toBe(true);
    expect(canExplain(getCalculator("odds-ratio-calculator")!)).toBe(true);
    expect(canJustify(getCalculator("odds-ratio-calculator")!)).toBe(false);
    expect(canExplain(getCalculator("questionnaire-builder")!)).toBe(false);
  });
  it("reads the note a calculator page shows, and ignores anything else", () => {
    expect(readPrefillNote(JSON.stringify({ reason: "r", filled: [{ id: "p", label: "P", value: "0.2" }, { id: 3 }], missing: ["x"] }))).toEqual({ reason: "r", filled: [{ id: "p", label: "P", value: "0.2" }], missing: ["x"] });
    expect(readPrefillNote("not json")).toBeNull();
    expect(readPrefillNote(null)).toBeNull();
  });
});
