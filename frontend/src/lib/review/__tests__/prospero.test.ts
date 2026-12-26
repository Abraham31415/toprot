import { describe, expect, it } from "vitest";
import { prosperoAnswers, prosperoText } from "../prospero";
import { getChecklist, suggestChecklist } from "@/lib/checklists/data";
import { guidelineFor } from "@/lib/writing/ready";

const version = {
  study_title: "Prevalence of myopia among school children in sub-Saharan Africa: a systematic review",
  study_design: "Systematic review and meta-analysis", anticipated_start_date: "2027-02-01", anticipated_end_date: "2027-08-31",
  principal_investigator_name: "A. Researcher", research_question: "What is the prevalence of myopia?", target_population: "Children aged 5 to 18 years",
  setting: "Schools in sub-Saharan Africa", inclusion_criteria: ["Cross-sectional studies", " "], exclusion_criteria: ["Clinic-based samples"],
  statistical_methods: null, site: null, sites: [{ name: "Makerere University", country: "UG" }], dissemination_plan: "",
  design_details: { review_question: "Population: school children; outcome: myopia prevalence", databases: "PubMed, Embase, AJOL", synthesis_method: "Random-effects meta-analysis of logit proportions" },
};

describe("PROSPERO answers", () => {
  const p = prosperoAnswers(version, [{ objective_type: "secondary", description: "Compare by region", display_order: 2 }, { objective_type: "primary", description: "Estimate pooled prevalence", display_order: 1 }]);
  it("fills the fields the protocol holds, in the form's order", () => {
    expect(p.answers.map((a) => a.field)).toEqual([
      "Review title", "Anticipated or actual start date", "Anticipated completion date", "Named contact", "Review question", "Searches",
      "Participants or population", "Eligibility (population, intervention or exposure, comparator and study types)", "Context", "Main outcome(s)", "Additional outcome(s)",
      "Strategy for data synthesis", "Type and method of review", "Country",
    ]);
    const get = (f: string) => p.answers.find((a) => a.field === f)!.value;
    expect(get("Review question")).toBe("Population: school children; outcome: myopia prevalence");
    expect(get("Anticipated or actual start date")).toBe("1 February 2027");
    expect(get("Eligibility (population, intervention or exposure, comparator and study types)")).toBe("Inclusion:\n- Cross-sectional studies\n\nExclusion:\n- Clinic-based samples");
    expect(get("Main outcome(s)")).toBe("Estimate pooled prevalence");
    expect(get("Country")).toBe("Uganda");
  });
  it("names the fields left for the researcher, and writes nothing for them", () => {
    expect(p.missing).toEqual(expect.arrayContaining(["Search strategy", "Data extraction (selection and coding)", "Risk of bias (quality) assessment", "Dissemination plans", "Funding sources"]));
    expect(prosperoText(p.answers.slice(0, 1))).toBe("Review title\nPrevalence of myopia among school children in sub-Saharan Africa: a systematic review\n");
  });
});

describe("checklists for reviews", () => {
  it("suggests PRISMA-ScR for scoping reviews and PRISMA 2020 for systematic reviews", () => {
    expect(suggestChecklist("Scoping review")).toBe("prisma_scr");
    expect(suggestChecklist("Systematic review and meta-analysis")).toBe("prisma");
    expect(guidelineFor("systematic_review", "prisma_scr")).toBe("prisma_scr");
    expect(guidelineFor("systematic_review", "prisma")).toBe("prisma");
  });
  it("numbers items as the official checklists do", () => {
    expect(getChecklist("prisma_scr")!.items.map((i) => i.key)).toEqual(Array.from({ length: 22 }, (_, i) => String(i + 1)));
    expect(getChecklist("prisma_p")!.items.map((i) => i.key)).toEqual(["1a", "1b", "2", "3a", "3b", "4", "5a", "5b", "5c", "6", "7", "8", "9", "10", "11a", "11b", "11c", "12", "13", "14", "15a", "15b", "15c", "15d", "16", "17"]);
  });
});
