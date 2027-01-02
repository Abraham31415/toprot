import { describe, expect, it } from "vitest";
import { runAnalysis } from "../../engine/run";
import { plannedItems } from "../../planned";
import { planFromProtocol, proposalSummary, readAnalysePlan, toParams, type RawAnalysePlan } from "../plan";
import { ANALYSE_SYSTEM, analyseText, type AnalyseContext } from "../send";
import { eyeSurvey } from "./made-up";

const d = eyeSurvey();
const item = (over: Partial<RawAnalysePlan["items"][number]>): RawAnalysePlan["items"][number] => ({ objective_ref: "", method: "table1", reason: "", check_first: "", outcome: "", event: "", exposure: "", by: "", time: "", variables: [], factors: [], adjusted: [], tests: [], adjust_rule: "", ...over });
const ctx: AnalyseContext = {
  design: "Cross-sectional", question: "What is the prevalence of visual impairment and what is it linked to?",
  objectives: [{ ref: "o1", label: "Specific objective 1", description: "To determine the prevalence of visual impairment" }, { ref: "o2", label: "Specific objective 2", description: "To determine the factors associated with visual impairment" }, { ref: "o3", label: "Specific objective 3", description: "To compare intraocular pressure between people with and without diabetes" }],
  planned: [{ objectiveRef: "o2", method: "associated_factors", outcome: "poor_vision", exposure: "diabetes" }],
  vars: [{ slug: "vi", name: "Visual impairment", type: "binary", role: "outcome", description: "Presenting acuity worse than 6/18 in the better eye" }, { slug: "dm", name: "Diabetes", type: "binary", role: "exposure" }, { slug: "age", name: "Age", type: "continuous", role: "covariate" }],
  links: [{ slug: "vi", column: "poor_vision" }, { slug: "dm", column: "diabetes" }, { slug: "age", column: "age" }],
};

describe("what Analyse with AI sends", () => {
  const sent = analyseText(d, ctx, { extra: "Also compare pressure by sex" });
  it("sends the objectives, planned analyses and protocol variables with their columns", () => {
    expect(sent.text).toContain("- o2 | Specific objective 2: To determine the factors associated with visual impairment");
    expect(sent.text).toContain("- o2 | associated_factors | outcome: poor_vision | exposure or group: diabetes");
    expect(sent.text).toContain("- Visual impairment | outcome | column poor_vision | Presenting acuity worse than 6/18 in the better eye");
    expect(sent.text).toContain("ALSO ASKED: Also compare pressure by sex");
  });
  it("never sends a row, a private column or a category's answers", () => {
    expect(sent.text).not.toMatch(/EYE-10|Okello|Kampala|Wakiso/);
    expect(sent.columns).not.toContain("study_id"); expect(sent.columns).not.toContain("full_name");
    expect(sent.private).toBe(2);
  });
  it("uses the aim and the main outcome when there is no protocol", () => {
    const t = analyseText(d, { objectives: [], planned: [], vars: [], links: [] }, { aim: "What is linked to poor vision?", outcome: "poor_vision" }).text;
    expect(t).toContain("AIM (no protocol; the researcher wrote): What is linked to poor vision?");
    expect(t).toContain("MAIN OUTCOME COLUMN: poor_vision");
    expect(ANALYSE_SYSTEM).toContain("never calculate anything");
  });
});

describe("a proposal becomes a method's checked settings", () => {
  it("fills only the fields the method has", () => {
    expect(toParams("prevalence_ratios", item({ outcome: "poor_vision", factors: ["age", "sex"], adjusted: ["age"], exposure: "x", variables: ["y"] }))).toEqual({ outcome: "poor_vision", factors: ["age", "sex"], adjustRule: "pick", adjusted: ["age"] });
    expect(toParams("crosstab", item({ outcome: "poor_vision", exposure: "diabetes" }))).toEqual({ row: "diabetes", col: "poor_vision" });
    expect(toParams("kaplan_meier", item({ outcome: "died", time: "months", exposure: "sex" }))).toEqual({ time: "months", event: "died", group: "sex" });
    expect(toParams("table1", item({ variables: ["age", "sex"], exposure: "diabetes" }))).toEqual({ variables: ["age", "sex"], by: "diabetes" });
  });
  it("refuses a column that is not there, or has the wrong kind of values, with the reason", () => {
    const r = readAnalysePlan({ message: "", items: [
      item({ objective_ref: "o2", method: "prevalence_ratios", outcome: "poor_vision", factors: ["age", "glaucoma"] }),
      item({ objective_ref: "o3", method: "ttest_ind", outcome: "sex", exposure: "diabetes" }),
      item({ objective_ref: "o3", method: "ttest_ind", outcome: "iop", exposure: "diabetes", reason: "Two groups, a measurement." }),
    ] }, d, { tier: "standard", objectives: ["o1", "o2", "o3"] });
    expect(r.proposals).toHaveLength(1);
    expect(r.proposals[0]).toMatchObject({ method: "ttest_ind", params: { outcome: "iop", group: "diabetes" }, objectiveRef: "o3", locked: false, from: "ai" });
    expect(r.left.join(" ")).toMatch(/glaucoma/);
    expect(r.left.join(" ")).toMatch(/"sex" must be numeric/);
  });
  it("drops an unknown objective link and repeats, and marks a method the plan does not include", () => {
    const x = item({ objective_ref: "made-up", method: "prevalence_ratios", outcome: "poor_vision", factors: ["age"] });
    const r = readAnalysePlan({ message: "  A plan.  ", items: [x, x] }, d, { tier: "basic", objectives: ["o1"] });
    expect(r.message).toBe("A plan.");
    expect(r.proposals).toHaveLength(1);
    expect(r.proposals[0]).toMatchObject({ objectiveRef: null, locked: true });
  });
  it("says what a proposal uses in one line", () => {
    expect(proposalSummary({ params: { outcome: "poor_vision", factors: ["age", "sex", "diabetes"], adjusted: ["age", "sex"] } }, (n) => ({ poor_vision: "Visual impairment", age: "Age" } as Record<string, string>)[n] ?? n))
      .toBe("Visual impairment, with Age, sex and diabetes, adjusted for Age and sex");
  });
});

describe("the protocol's own plan, without AI", () => {
  it("takes the planned analyses this dataset can run, with their objective", () => {
    const items = plannedItems({ plan: [{ objective_ref: "o2", outcome: "vi", exposure: "dm", method: "", method_id: "associated_factors" }, { objective_ref: "o1", outcome: "missing", exposure: "", method: "Frequency tables" }], columns: d.variables.map((v) => v.name), mappings: ctx.links, variableNames: {}, analyses: [], currentVersionId: null });
    expect(planFromProtocol(items, d, "standard")).toEqual([expect.objectContaining({ objectiveRef: "o2", method: "associated_factors", params: expect.objectContaining({ outcome: "poor_vision", factors: ["diabetes"] }), from: "plan", locked: false })]);
    // With the protocol's roles, the factors and the adjusted model take its exposures and covariates too.
    const withRoles = planFromProtocol(items, d, "standard", { exposures: ["diabetes"], covariates: ["age", "sex"] });
    expect(withRoles[0].params).toMatchObject({ factors: ["diabetes", "age", "sex"], adjusted: ["diabetes", "age", "sex"] });
  });
  it("fills a characteristics table planned with no variables, and keeps a frequency table to the outcome", () => {
    const items = plannedItems({ plan: [{ objective_ref: "o1", outcome: "", exposure: "sex", method: "", method_id: "table1" }, { objective_ref: "o2", outcome: "vi", exposure: "", method: "", method_id: "frequencies" }], columns: d.variables.map((v) => v.name), mappings: ctx.links, variableNames: {}, analyses: [], currentVersionId: null });
    const roles = { exposures: ["diabetes"], covariates: ["age", "sex"] };
    expect(planFromProtocol(items, d, "standard")).toHaveLength(1); // without roles there is nothing to describe
    const [t1, fr] = planFromProtocol(items, d, "standard", roles);
    expect(t1).toMatchObject({ method: "table1", params: { variables: ["diabetes", "age"], by: "sex" } });
    expect(fr).toMatchObject({ method: "frequencies", params: { variables: ["poor_vision"] } });
  });
});

describe("the key example, end to end", () => {
  // What the model returns for the eye survey's three objectives; the numbers come only from running the checked settings.
  const raw: RawAnalysePlan = { message: "One analysis for each objective, after a Table 1.", figures: [], items: [
    item({ method: "table1", variables: ["age", "sex", "district", "diabetes"], reason: "Describes the participants." }),
    item({ objective_ref: "o1", method: "frequencies", variables: ["poor_vision"], reason: "A prevalence is a proportion with its interval." }),
    item({ objective_ref: "o2", method: "prevalence_ratios", outcome: "poor_vision", factors: ["age", "sex", "district", "diabetes"], adjusted: ["age", "sex", "diabetes"], reason: "The outcome is common in a cross-sectional study, so prevalence ratios read better than odds ratios.", check_first: "About 10 events for each factor in the adjusted model." }),
    item({ objective_ref: "o3", method: "ttest_ind", outcome: "iop", exposure: "diabetes", reason: "A measurement compared between two groups." }),
  ] };
  const plan = readAnalysePlan(raw, d, { tier: "standard", objectives: ctx.objectives.map((o) => o.ref) });
  it("keeps every proposal, each linked to its objective", () => {
    expect(plan.left).toEqual([]);
    expect(plan.proposals.map((p) => [p.objectiveRef, p.method])).toEqual([[null, "table1"], ["o1", "frequencies"], ["o2", "prevalence_ratios"], ["o3", "ttest_ind"]]);
  });
  it("runs each in the engine and gets the tables a results chapter needs", () => {
    const out = plan.proposals.map((p) => runAnalysis(p.method, p.params, d).result);
    expect(out[0].tables[0].title).toBe("Characteristics of the sample");
    expect(out[1].tables[0].rows.some((r) => String(r[0]).includes("Yes"))).toBe(true);
    expect(out[2].tables[0].title).toBe("Factors associated with Visual impairment: prevalence ratios");
    expect(out[2].tables[0].columns).toContain("Adjusted PR (95% CI)");
    expect(out[3].keyResults.p).toEqual(expect.any(Number));
  });
});
