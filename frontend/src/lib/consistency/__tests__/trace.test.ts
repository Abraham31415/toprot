import { describe, expect, it } from "vitest";
import { buildTrace, unlinkedVariables, type TraceInput } from "../trace";

const A = "11111111-1111-4111-8111-111111111111", B = "22222222-2222-4222-8222-222222222222";
const input: TraceInput = {
  objectives: [
    { ref: "33333333-3333-4333-8333-333333333333", objective_type: "primary", description: "To study cataract" },
    { ref: A, objective_type: "secondary", description: "To determine prevalence", research_question: "What is the prevalence?" },
    { ref: B, objective_type: "secondary", description: "To identify factors" },
  ],
  variables: [
    { name: "Cataract", slug: "cataract", role: "outcome", objectiveRefs: [A, B] },
    { name: "Symptoms", slug: "symptoms", role: "exposure", objectiveRefs: [B] },
    { name: "Study ID", slug: "study_id", role: "identifier", objectiveRefs: [] },
    { name: "Age", slug: "age", role: "covariate", objectiveRefs: [] },
  ],
  questionnaires: [{ title: "Baseline", slugs: ["cataract", "symptoms_1", "symptoms_2"] }],
  datasets: [{ id: "d1", name: "Baseline responses", columns: ["record_id", "cataract", "symptoms_1"] }, { id: "d2", name: "Clean", columns: ["sx"] }],
  mappings: [{ slug: "symptoms", datasetId: "d2", column: "sx" }],
  analysisPlan: [{ objective_ref: A, outcome: "cataract", exposure: "", method: "Descriptive statistics" }],
  analyses: [{ id: "an1", datasetId: "d1", title: "Prevalence of cataract", objectiveRef: A }],
};

describe("trace from objectives to analyses", () => {
  const t = buildTrace(input);

  it("follows each specific objective through its variables, questions, columns and analyses", () => {
    expect(t.map((o) => o.label)).toEqual(["Specific objective 1", "Specific objective 2"]);
    expect(t[0]).toMatchObject({ question: "What is the prevalence?", planned: ["Descriptive statistics of cataract"], analyses: [{ id: "an1", datasetId: "d1", title: "Prevalence of cataract" }], gaps: [] });
    expect(t[0].variables).toEqual([{ name: "Cataract", slug: "cataract", questions: ["Baseline"], column: { dataset: "Baseline responses", datasetId: "d1", column: "cataract" }, gaps: [] }]);
  });

  it("prefers the researcher's link to a column of the same name, and flags the gaps", () => {
    expect(t[1].variables.find((v) => v.slug === "symptoms")?.column).toEqual({ dataset: "Clean", datasetId: "d2", column: "sx" });
    expect(t[1].gaps).toEqual(["no research question", "no planned analysis", "no saved analysis yet"]);
  });

  it("lists variables serving no objective, leaving identifiers out", () => {
    expect(unlinkedVariables(input)).toEqual(["Age"]);
  });

  it("does not flag missing questions or columns before there are any questionnaires or datasets", () => {
    const early = buildTrace({ ...input, questionnaires: [], datasets: [], mappings: [], analyses: [] });
    expect(early[0].variables[0].gaps).toEqual([]);
    expect(early[0].gaps).toEqual([]);
  });
});
