import { describe, expect, it } from "vitest";
import { CHECKLISTS, checklistCsv, getChecklist, suggestChecklist, tally } from "../data";

describe("reporting checklists", () => {
  it("number items as in the official statements", () => {
    const count = (id: string) => getChecklist(id)!.items.length;
    expect(count("strobe")).toBe(22);   // STROBE: items 1 to 22
    expect(count("consort")).toBe(37);  // CONSORT 2010: 25 items, 37 with sub-items
    expect(count("prisma")).toBe(42);   // PRISMA 2020: 27 items, 42 with sub-items
    expect(count("stard")).toBe(34);    // STARD 2015: 30 items, 34 with sub-items
    expect(count("care")).toBe(13);     // CARE: 13 items
    expect(getChecklist("consort")!.items.at(-1)!.key).toBe("25");
    expect(getChecklist("prisma")!.items.at(-1)!.key).toBe("27");
    expect(getChecklist("stard")!.items.at(-1)!.key).toBe("30");
  });
  it("has unique keys matching the database rule, a verified DOI and no em dashes", () => {
    for (const c of CHECKLISTS) {
      const keys = c.items.map((i) => i.key);
      expect(new Set(keys).size, c.id).toBe(keys.length);
      for (const k of keys) expect(k).toMatch(/^[0-9]{1,2}[a-f]?$/);
      expect(c.doi).toMatch(/^10\.\d{4,}\//);
      expect(JSON.stringify(c)).not.toContain("\u2014");
    }
  });
  it("suggests a guideline from the protocol's study design, or nothing", () => {
    expect(suggestChecklist("Prospective cohort study")).toBe("strobe");
    expect(suggestChecklist("Cross-sectional survey")).toBe("strobe");
    expect(suggestChecklist("Randomised controlled trial")).toBe("consort");
    expect(suggestChecklist("Systematic review and meta-analysis of randomised trials")).toBe("prisma");
    expect(suggestChecklist("Diagnostic accuracy study")).toBe("stard");
    expect(suggestChecklist("Case report")).toBe("care");
    expect(suggestChecklist("Qualitative interviews")).toBeNull();
    expect(suggestChecklist("")).toBeNull();
  });
  it("counts marks without scoring, treating unmarked items as not yet reported", () => {
    const c = getChecklist("care")!;
    expect(tally(c, new Map([["1", "reported"], ["2", "not_applicable"], ["3", "unsure"]]))).toEqual({ reported: 1, not_applicable: 1, unsure: 1, missing: 10 });
  });
  it("exports every item as CSV with the source", () => {
    const c = getChecklist("care")!;
    const csv = checklistCsv(c, new Map([["1", { status: "reported", location: "Title, \"p 1\"", note: "" }]]));
    const lines = csv.trim().split("\r\n");
    expect(lines[0]).toBe('"Item","Section","Topic","Status","Where reported","Note"');
    expect(lines[1]).toContain('"Reported","Title, ""p 1"""');
    expect(lines[2]).toContain('"Not yet reported"');
    expect(csv).toContain("https://doi.org/10.7453/gahmj.2013.008");
  });
});
