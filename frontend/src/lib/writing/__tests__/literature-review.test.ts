import { describe, expect, it } from "vitest";
import { headingContext, isGapHeading, objectiveForHeading } from "../literature-review";
import { buildLiteratureReviewDoc, isTemplateId } from "../templates";
import { validateDoc } from "../doc";

const objectives = [
  { label: "Specific objective 1", ref: "a", description: "To determine the prevalence of glaucoma among adults", question: "What is the prevalence?" },
  { label: "Specific objective 2", ref: "b", description: "To determine factors associated with glaucoma" },
];
const variables = [
  { variable_name: "Glaucoma", role: "outcome", objective_refs: ["a", "b"] },
  { variable_name: "Age", role: "exposure", objective_refs: ["b"] },
];

describe("objectiveForHeading", () => {
  it("finds the objective by its words or by its number", () => {
    expect(objectiveForHeading("Specific objective 2: To determine factors associated with glaucoma", objectives)?.ref).toBe("b");
    expect(objectiveForHeading("The prevalence of glaucoma among adults", objectives)).toBeNull();
    expect(objectiveForHeading("To determine the prevalence of glaucoma among adults in Africa", objectives)?.ref).toBe("a");
    expect(objectiveForHeading("Specific objective 1", objectives)?.ref).toBe("a");
    expect(objectiveForHeading("Risk factors", objectives)).toBeNull();
  });
});

describe("headingContext", () => {
  it("gives an objective heading its objective, research question and variables", () => {
    const t = headingContext("Specific objective 2: To determine factors associated with glaucoma", { title: "Glaucoma in Kampala", design: "Cross-sectional" }, objectives, variables);
    expect(t).toBe([
      "Study title: Glaucoma in Kampala", "Design: Cross-sectional",
      "Heading being written: Specific objective 2: To determine factors associated with glaucoma",
      "This heading is about Specific objective 2: To determine factors associated with glaucoma",
      "Variables that serve it: Glaucoma (outcome); Age (exposure)",
    ].join("\n"));
  });
  it("gives any other heading the objectives in brief", () => {
    const t = headingContext("Risk factors", { title: "Glaucoma in Kampala" }, objectives, variables);
    expect(t).toContain("The study's objectives:\n- Specific objective 1: To determine the prevalence of glaucoma among adults");
    expect(t).not.toContain("Variables");
  });
});

describe("the gap heading", () => {
  it("is recognised and gets the protocol's gap and the earlier headings", () => {
    expect(isGapHeading("Gap in the literature")).toBe(true);
    expect(isGapHeading("Summary of gaps")).toBe(true);
    expect(isGapHeading("Risk factors")).toBe(false);
    const t = headingContext("Gap in the literature", { title: "Glaucoma in Kampala" }, objectives, variables,
      { protocolGap: "No study has measured glaucoma in Kampala.", earlier: "Risk factors\nAge raises the risk." });
    expect(t).toContain("The gap stated in the protocol's Background: No study has measured glaucoma in Kampala.");
    expect(t).toContain("What the earlier headings of this chapter say (the author's own text):\nRisk factors\nAge raises the risk.");
    expect(headingContext("Risk factors", { title: "x" }, objectives, variables, { protocolGap: "y", earlier: "z" })).not.toContain("protocol's Background");
  });
});

describe("buildLiteratureReviewDoc", () => {
  const headings = (mode: "objective" | "theme", items: string[]) =>
    buildLiteratureReviewDoc(mode, items).content.filter((n) => n.type === "heading").map((n) => n.content?.[0]?.text);
  it("puts a heading per objective or theme between the search strategy and the gap in the literature", () => {
    expect(headings("objective", ["To determine the prevalence", "To determine factors"])).toEqual([
      "Introduction", "Search strategy", "Specific objective 1: To determine the prevalence", "Specific objective 2: To determine factors", "Gap in the literature",
    ]);
    expect(headings("theme", ["  Risk factors ", "", "Screening"])).toEqual(["Introduction", "Search strategy", "Risk factors", "Screening", "Gap in the literature"]);
  });
  it("is a valid Writing document and a known template", () => {
    expect(() => validateDoc(buildLiteratureReviewDoc("theme", []))).not.toThrow();
    expect(isTemplateId("literature_review")).toBe(true);
  });
});
