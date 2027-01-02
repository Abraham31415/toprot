import { describe, expect, it } from "vitest";
import REF from "./factors-reference.json";
import { runAnalysis } from "../engine/run";
import { analyseFactors } from "../engine/factors";
import { adjustedFor, modelRoom, protocolSet, roomLine } from "../engine/adjust";
import { rolePrefill } from "../protocol-vars";
import { readAnalysePlan } from "../analyse/plan";
import { eyeSurvey } from "../analyse/__tests__/made-up";
import type { Cell, Dataset, Variable } from "../types";

// The same made-up study the factors tables are checked against statsmodels with (factors-reference.json).
const YN = { "0": "No", "1": "Yes" };
const V = (name: string, over: Partial<Variable> = {}): Variable => ({ name, type: "string", measure: "nominal", ...over });
const data = REF.data as unknown as Record<string, Cell[]>;
const study: Dataset = {
  variables: [V("y", { type: "numeric", label: "Dry eye", valueLabels: YN }), V("age", { type: "numeric", measure: "scale", label: "Age (years)" }), V("sex", { label: "Sex" }), V("region", { label: "Region" }), V("smoker", { type: "numeric", label: "Smokes now", valueLabels: YN }), V("water", { label: "Water source" })],
  columns: ["y", "age", "sex", "region", "smoker", "water"].map((k) => data[k]),
};
const all = ["age", "sex", "region", "smoker", "water"];
const run = (params: Record<string, unknown>, method = "associated_factors") => runAnalysis(method, { outcome: "y", factors: all, ...params }, study);

describe("the protocol's set", () => {
  it("is the main exposure and the protocol's confounders, in the factors' order", () => {
    expect(protocolSet(["diabetes", "age", "sex", "district"], { exposures: ["diabetes", "district"], covariates: ["age", "sex"] })).toEqual(["diabetes", "age", "sex"]);
    expect(protocolSet(["age", "district", "diabetes"], { exposures: ["diabetes", "district"], covariates: ["age"] })).toEqual(["age", "district"]);
    expect(adjustedFor({ factors: all, adjustRule: "all" }, null)).toEqual(all);
    expect(adjustedFor({ factors: all, adjustRule: "pick", adjusted: ["age", "nope"] }, null)).toEqual(["age"]);
  });
  it("fills a factors table from the protocol with that rule, not every factor", () => {
    expect(rolePrefill("prevalence_ratios", { outcome: "vi", exposures: ["diabetes", "district"], covariates: ["age", "sex"] }))
      .toEqual({ outcome: "vi", factors: ["diabetes", "district", "age", "sex"], adjustRule: "protocol", adjusted: ["diabetes", "age", "sex"] });
  });
});

describe("the model's room, counted before anything is fitted", () => {
  it("matches the events and coefficients of the model the analysis then fits", () => {
    for (const [method, adjusted] of [["associated_factors", ["age", "sex", "region", "water"]], ["prevalence_ratios", ["sex", "region"]], ["factors_continuous", ["sex", "region", "smoker"]]] as const) {
      const params = method === "factors_continuous" ? { outcome: "age", factors: ["sex", "region", "smoker", "water"] } : { outcome: "y", factors: all };
      const { result } = runAnalysis(method, { ...params, adjustRule: "pick", adjusted: [...adjusted] }, study);
      const room = modelRoom(study, params, method === "associated_factors" ? "or" : method === "prevalence_ratios" ? "pr" : "beta", [...adjusted])!;
      const k = result.keyResults;
      expect(room.n).toBe(k.n_adjusted);
      if (method !== "factors_continuous") expect(room.events).toBe(Math.min(k.events_adjusted as number, (k.n_adjusted as number) - (k.events_adjusted as number)));
      const said = result.assumptions.find((a) => /per variable/.test(a.name))!.detail.match(/for each of the (\d+) coefficients/)!;
      expect(room.coefficients).toBe(Number(said[1]));
    }
  });
  it("says when the model is too large and how many coefficients the data support", () => {
    expect(roomLine({ n: 100, events: 31, coefficients: 5, per: 6.2, supports: 3 }, "or")).toBe("About 6.2 events for each of the 5 coefficients (31 events). About 10 is the usual minimum; your data support about 3.");
    expect(roomLine({ n: 300, events: 300, coefficients: 3, per: 100, supports: 30 }, "beta")).toBe("About 100 people for each of the 3 coefficients (300 people).");
  });
});

describe("the rule, in the result", () => {
  it("by crude p-value: adjusts for the factors below the cut-off, exactly as if picked by hand, and records the set", () => {
    const crude = analyseFactors(study, { outcome: "y", factors: all, adjusted: [], conf: 0.95 });
    const below = crude.factors.filter((f) => f.test && f.test.p < 0.2).map((f) => f.name);
    expect(below.length).toBeGreaterThan(0);
    expect(below.length).toBeLessThan(all.length);
    const byP = run({ adjustRule: "p" }), byHand = run({ adjustRule: "pick", adjusted: below, cutoff: 0.2 });
    expect(byP.params.adjusted).toEqual(below);
    expect(byP.params.cutoff).toBe(0.2);
    expect(byP.result.keyResults.adjust_rule).toBe("p");
    expect(byP.result.tables[0].rows).toEqual(byHand.result.tables[0].rows);
    expect(byP.result.methodsText).toContain("Factors with a crude p-value below 0.20 were considered for the adjusted model");
  });
  it("says in the methods text how the set was chosen", () => {
    expect(run({ adjustRule: "all" }).params.adjusted).toEqual(all);
    expect(run({ adjustRule: "all" }).result.methodsText).toContain("All factors were entered together in the adjusted model.");
    expect(run({ adjustRule: "protocol", adjusted: ["smoker", "age", "sex"] }).result.methodsText).toContain("the main exposure and the confounders named in the study protocol, chosen before the data were analysed");
    expect(run({ adjustRule: "p", cutoff: 0.000001 }).result.methodsText).toContain("No factor had a crude p-value below");
    expect(run({ adjusted: ["age"] }).result.keyResults.adjust_rule).toBe("pick");
  });
});

describe("Analyse with AI keeps the adjusted model within the events", () => {
  const d = eyeSurvey(60);
  const item = { objective_ref: "", method: "associated_factors" as const, reason: "", check_first: "", outcome: "poor_vision", event: "", exposure: "", by: "", time: "", variables: [], factors: ["diabetes", "age", "sex", "district"], adjusted: ["diabetes", "age", "sex", "district"], tests: [], adjust_rule: "pick" as const };
  it("says first when the proposed model is too large for the events", () => {
    const [p] = readAnalysePlan({ message: "", items: [item] }, d, { tier: "standard", objectives: [] }).proposals;
    expect(p.checkFirst).toMatch(/^About [\d.]+ events for each of the 5 coefficients .* your data support about \d+\.$/);
  });
  it("leaves a crude p-value rule to be settled when it runs", () => {
    const [p] = readAnalysePlan({ message: "", items: [{ ...item, adjust_rule: "p" }] }, d, { tier: "standard", objectives: [] }).proposals;
    expect(p.params).toMatchObject({ adjustRule: "p" });
    expect(p.params.adjusted).toBeUndefined();
    expect(p.checkFirst).toBe("");
  });
});
