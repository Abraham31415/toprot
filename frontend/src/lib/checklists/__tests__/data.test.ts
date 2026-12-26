import { describe, expect, it } from "vitest";
import { CHECKLISTS, checklistCsv, checklistsFor, getChecklist, suggestChecklist, tally } from "../data";

describe("reporting checklists", () => {
  it("number items as in the official statements", () => {
    const count = (id: string) => getChecklist(id)!.items.length;
    expect(count("strobe")).toBe(22);   // STROBE: items 1 to 22
    expect(count("consort")).toBe(42);  // CONSORT 2025: 30 items, 42 with sub-items
    expect(count("consort2010")).toBe(37); // CONSORT 2010: 25 items, 37 with sub-items
    expect(count("prisma")).toBe(42);   // PRISMA 2020: 27 items, 42 with sub-items
    expect(count("stard")).toBe(34);    // STARD 2015: 30 items, 34 with sub-items
    expect(count("care")).toBe(13);     // CARE: 13 items
    expect(getChecklist("consort")!.items.at(-1)!.key).toBe("30");
    expect(getChecklist("consort2010")!.items.at(-1)!.key).toBe("25");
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
  it("follows the CONSORT 2025 numbering, with the open science section", () => {
    const c = getChecklist("consort")!;
    expect(c.doi).toBe("10.1136/bmj-2024-081123");
    expect(c.items.map((i) => i.key)).toEqual([
      "1a", "1b", "2", "3", "4", "5a", "5b", "6", "7", "8", "9", "10", "11", "12a", "12b", "13", "14", "15", "16a", "16b", "17a", "17b",
      "18", "19", "20a", "20b", "21a", "21b", "21c", "21d", "22a", "22b", "23a", "23b", "24a", "24b", "25", "26", "27", "28", "29", "30",
    ]);
    expect(c.items.filter((i) => i.section === "Open science").map((i) => i.key)).toEqual(["2", "3", "4", "5a", "5b"]);
  });
  it("offers CONSORT 2010 only to a project that already has marks for it", () => {
    expect(checklistsFor(new Set()).map((c) => c.id)).toEqual(["strobe", "consort", "prisma", "prisma_scr", "prisma_p", "stard", "care"]);
    expect(checklistsFor(new Set(["consort2010"])).map((c) => c.id)).toContain("consort2010");
    expect(getChecklist("consort2010")!.supersededBy).toBe("consort");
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
