import { describe, expect, it } from "vitest";
import { getCalculator } from "@/lib/tools/registry";
import { recompute } from "@/lib/tools/recompute";
import { namesOtherSource, paragraphForProtocol, readExplain, sourceText } from "@/lib/tools/ai/explain";
import { defaultValues } from "@/lib/tools/draft";

const calc = getCalculator("sample-size-two-proportions")!;
const raw = { ...defaultValues(calc.fields), nonresponse: "0.1" };
const r = recompute(calc.slug, raw);
if ("error" in r) throw new Error(r.error);
const source = sourceText(calc, raw, r.result);

describe("what AI reads about a result", () => {
  it("holds the inputs, the result and the calculator's own references", () => {
    expect(source).toContain("- Proportion in group 1: 0.4");
    expect(source).toContain(`${r.result.headline!.label}: ${r.result.headline!.value}`);
    expect(source).toContain(`[1] ${calc.references[0]}`);
  });
});

describe("reading what AI wrote", () => {
  const total = r.result.rows!.find(([k]) => k === "Total")![1];
  it("passes text whose numbers are all in the result", () => {
    const out = readExplain({ text: `With proportions of 0.4 and 0.25, 80% power and 10% nonresponse, the study needs ${total} participants in total.`, cites: [1, 9, 1] }, calc, source, "justify");
    expect(out.untraced).toEqual([]);
    expect(out.references).toEqual([calc.references[0]]);
    expect(out.namesSource).toBe(false);
  });
  it("flags a number that is not in the result", () => {
    expect(readExplain({ text: "The study needs 4321 participants.", cites: [] }, calc, source, "justify").untraced).toEqual(["4321"]);
  });
  it("keeps no references for a plain explanation", () => {
    expect(readExplain({ text: "It means this.", cites: [1] }, calc, source, "explain").references).toEqual([]);
  });
  it("flags an author the calculator's references do not name", () => {
    expect(source).toContain("Fleiss");
    expect(namesOtherSource("Using the formula of Fleiss et al.", source)).toBe(false);
    expect(namesOtherSource("As shown by Nakamura et al., this holds.", source)).toBe(true);
    expect(source).not.toContain("Cohen");
    expect(namesOtherSource("A common choice (Cohen, 1988) is 0.5.", source)).toBe(true);
    expect(namesOtherSource("No names here.", source)).toBe(false);
  });
  it("puts the formula source after the paragraph for the protocol", () => {
    expect(paragraphForProtocol("Text. ", ["Ref A", "Ref B"])).toBe("Text.\n\nFormula source: Ref A; Ref B");
    expect(paragraphForProtocol("Text.", [])).toBe("Text.");
  });
});
