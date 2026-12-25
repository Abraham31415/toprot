import { describe, expect, it } from "vitest";
import { cleanFrontMatter, definitionsFromVariables, sortedAbbreviations, standardDeclaration, supervisorLines } from "../front-matter";
import { allocateByFlow, allocationRows, cleanSites } from "../sites";

describe("front matter", () => {
  it("keeps known keys, tidies text and drops empty rows unless they are being typed", () => {
    const raw = {
      registration_number: "  2025/HD07/12345U ", institution: "Makerere University\r\n  College of Health Sciences  \n\n\n\nDepartment", evil: "x",
      supervisors: [{ name: " Dr. A ", qualifications: "MBChB,  MMed" }, { name: "", qualifications: "" }, "nope"],
      abbreviations: [{ short: "COPD", meaning: "Chronic obstructive pulmonary disease" }, { short: "", meaning: "" }],
      definitions: [{ term: "Cataract", definition: "Lens opacity\nof grade 2 or more" }],
    };
    const fm = cleanFrontMatter(raw);
    expect(fm).toEqual({
      registration_number: "2025/HD07/12345U",
      institution: "Makerere University\nCollege of Health Sciences\n\nDepartment",
      supervisors: [{ name: "Dr. A", qualifications: "MBChB, MMed" }],
      abbreviations: [{ short: "COPD", meaning: "Chronic obstructive pulmonary disease" }],
      definitions: [{ term: "Cataract", definition: "Lens opacity\nof grade 2 or more" }],
    });
    expect(cleanFrontMatter(raw, true).supervisors).toHaveLength(2);
    expect(cleanFrontMatter(null)).toEqual({});
    expect(cleanFrontMatter([1, 2])).toEqual({});
  });

  it("offers the usual declaration and sets out supervisors and abbreviations", () => {
    expect(standardDeclaration("Jane Doe")).toMatch(/^I, Jane Doe, declare that this research proposal is my original work/);
    expect(standardDeclaration("")).toMatch(/^I declare/);
    expect(supervisorLines({ supervisors: [{ name: "Dr. A", qualifications: "MBChB" }, { name: "Dr. B" }] })).toEqual(["SUPERVISORS", "Dr. A", "(MBChB)", "Dr. B"]);
    expect(supervisorLines({ supervisors: [{ name: "" }] })).toEqual([]);
    expect(sortedAbbreviations({ abbreviations: [{ short: "WHO", meaning: "World Health Organization" }, { short: "bmi", meaning: "Body mass index" }, { short: "X", meaning: "" }] }).map((a) => a.short)).toEqual(["bmi", "WHO"]);
  });

  it("suggests definitions from variables that have a description and are not yet defined", () => {
    const vars = [
      { variable_name: "Cataract", description: "Any lens opacity", role: "outcome" },
      { variable_name: "Age", description: "", role: "covariate" },
      { variable_name: "Study ID", description: "Participant number", role: "identifier" },
      { variable_name: "Smoking", description: "Ever smoked", role: "exposure" },
    ];
    expect(definitionsFromVariables({ definitions: [{ term: "smoking", definition: "x" }] }, vars)).toEqual([{ term: "Cataract", definition: "Any lens opacity" }]);
  });
});

describe("sample allocation across sites", () => {
  it("shares the total in proportion to weekly flow, adding up exactly", () => {
    const sites = cleanSites([{ name: "Mulago", flow: 8 }, { name: "Kiruddu", flow: 15 }]);
    const n = allocateByFlow(sites, 169)!;
    expect(n.reduce((a, b) => a + b, 0)).toBe(169);
    expect(n).toEqual([59, 110]);
    expect(allocateByFlow(cleanSites([{ name: "A", flow: 1 }, { name: "B", flow: 1 }, { name: "C", flow: 1 }]), 10)).toEqual([4, 3, 3]);
  });

  it("needs two or more sites, a flow for each and a total", () => {
    expect(allocateByFlow(cleanSites([{ name: "A", flow: 3 }]), 10)).toBeNull();
    expect(allocateByFlow(cleanSites([{ name: "A", flow: 3 }, { name: "B" }]), 10)).toBeNull();
    expect(allocateByFlow(cleanSites([{ name: "A", flow: 3 }, { name: "B", flow: 2 }]), null)).toBeNull();
  });

  it("keeps a valid flow and drops a bad one", () => {
    expect(cleanSites([{ name: "A", flow: "12" }, { name: "B", flow: -1 }, { name: "C", flow: "x" }]).map((s) => s.flow)).toEqual([12, undefined, undefined]);
  });

  it("gives table rows once every site has a flow and a sample size", () => {
    const rows = allocationRows(cleanSites([{ name: "A", flow: 8, sample_size: 59 }, { name: "B", flow: 15, sample_size: 110 }]))!;
    expect(rows.map((r) => [r.site, r.sample])).toEqual([["A", 59], ["B", 110]]);
    expect(rows[0].proportion).toBeCloseTo(8 / 23);
    expect(allocationRows(cleanSites([{ name: "A", flow: 8 }, { name: "B", flow: 15, sample_size: 110 }]))).toBeNull();
  });
});
