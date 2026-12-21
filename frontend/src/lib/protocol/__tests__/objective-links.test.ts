import { describe, expect, it } from "vitest";
import {
  cleanAnalysisPlan, cleanRefs, isRef, newRef, objectiveOptions, objectivesWithoutQuestion, researchQuestions, withRefs,
} from "../objective-links";
import { buildBlockContent, contentText, type ProtocolSnapshot } from "@/lib/writing/protocol-blocks";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

describe("objective refs", () => {
  it("makes valid, unique refs", () => {
    const refs = new Set(Array.from({ length: 50 }, newRef));
    expect(refs.size).toBe(50);
    for (const r of refs) expect(isRef(r)).toBe(true);
  });

  it("keeps existing refs and replaces missing or repeated ones", () => {
    const out = withRefs([
      { objective_type: "primary" as const, description: "a", ref: A },
      { objective_type: "secondary" as const, description: "b", ref: A },
      { objective_type: "secondary" as const, description: "c", ref: null },
      { objective_type: "secondary" as const, description: "d", ref: "not-a-uuid" },
    ]);
    expect(out[0].ref).toBe(A);
    expect(new Set(out.map((o) => o.ref)).size).toBe(4);
    expect(out.every((o) => isRef(o.ref))).toBe(true);
  });

  it("cleans a ref list to unique valid refs, optionally among the current objectives", () => {
    expect(cleanRefs([A, A, "x", 3, B])).toEqual([A, B]);
    expect(cleanRefs([A, B], new Set([B]))).toEqual([B]);
    expect(cleanRefs("nope")).toEqual([]);
  });
});

describe("objective options", () => {
  const objectives = [
    { objective_type: "primary" as const, description: "To determine the prevalence", ref: A },
    { objective_type: "secondary" as const, description: "  ", ref: newRef() },
    { objective_type: "secondary" as const, description: "To describe risk factors", ref: B },
    { objective_type: "secondary" as const, description: "No ref yet", ref: null },
  ];

  it("labels the general objective and numbers the specific ones, skipping empty or unsaved ones", () => {
    expect(objectiveOptions(objectives)).toEqual([
      { ref: A, label: "General objective", short: "General", description: "To determine the prevalence" },
      { ref: B, label: "Specific objective 1", short: "Specific 1", description: "To describe risk factors" },
    ]);
  });

  it("uses the trial labels when given", () => {
    expect(objectiveOptions(objectives, { primary: "Primary", secondary: "Secondary" }).map((o) => o.short)).toEqual(["Primary", "Secondary 1"]);
  });
});

describe("analysis plan", () => {
  it("keeps known keys, drops empty rows and caps text", () => {
    expect(cleanAnalysisPlan([
      { objective_ref: A, outcome: " vision ", exposure: "age", method: "Logistic regression", extra: "x" },
      { objective_ref: "bad", outcome: "", exposure: "", method: "" },
      "junk",
      { method: "m".repeat(400) },
    ])).toEqual([
      { objective_ref: A, outcome: "vision", exposure: "age", method: "Logistic regression" },
      { objective_ref: "", outcome: "", exposure: "", method: "m".repeat(300) },
    ]);
    expect(cleanAnalysisPlan({})).toEqual([]);
    expect(cleanAnalysisPlan(Array.from({ length: 80 }, () => ({ method: "t-test" })))).toHaveLength(50);
  });
});

describe("research questions", () => {
  const objectives = [
    { objective_type: "primary" as const, description: "To determine the prevalence" },
    { objective_type: "secondary" as const, description: "To describe risk factors", research_question: "What are the risk factors?" },
    { objective_type: "secondary" as const, description: "To compare clinics", research_question: " " },
  ];

  it("pairs the main question with the general objective and each specific question with its objective", () => {
    expect(researchQuestions("What is the prevalence?", objectives)).toEqual([
      { objective: "To determine the prevalence", question: "What is the prevalence?" },
      { objective: "To describe risk factors", question: "What are the risk factors?" },
    ]);
  });

  it("lists the specific objectives still without a question", () => {
    expect(objectivesWithoutQuestion(objectives)).toEqual([2]);
  });

  it("writes the specific questions after the main one in the protocol block", () => {
    const p: ProtocolSnapshot = { version: 1, research_question: "What is the prevalence?", objectives };
    expect(contentText(buildBlockContent("research_question", p))).toBe(
      "Main research question: What is the prevalence? Specific research question What are the risk factors?",
    );
    // With no specific questions the block reads as before.
    expect(contentText(buildBlockContent("research_question", { version: 1, research_question: "What is the prevalence?" }))).toBe("What is the prevalence?");
  });
});
