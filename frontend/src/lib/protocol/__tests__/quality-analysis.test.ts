import { describe, expect, it } from "vitest";
import { buildInitialSnapshot, runTier1Checks, sectionStatus } from "../quality";
import type { ObjectiveRow, ProtocolVersionRow } from "../types";

const version = (v: Partial<ProtocolVersionRow>) => ({ study_design: "cross-sectional", ...v }) as unknown as ProtocolVersionRow;
const primary = { id: "o1", objective_type: "primary", description: "To determine the prevalence of glaucoma", ref: "44444444-4444-4444-8444-444444444444" } as unknown as ObjectiveRow;
const flagged = (v: Partial<ProtocolVersionRow>) => runTier1Checks(buildInitialSnapshot(version(v), [primary], [], null)).some((i) => i.id === "objective-no-analysis");

describe("a primary objective with no analysis", () => {
  it("is flagged only when nothing in the statistical plan says how it is analysed", () => {
    expect(flagged({})).toBe(true);
    expect(flagged({ statistical_methods: "Prevalence with 95% confidence intervals." })).toBe(false);
    expect(flagged({ analysis_plan: [{ objective_ref: "44444444-4444-4444-8444-444444444444", outcome: "glaucoma", exposure: "", method: "Proportion" }] } as Partial<ProtocolVersionRow>)).toBe(false);
    // An earlier draft's primary analysis still counts until it is saved into the methods.
    expect(flagged({ primary_analysis: "Prevalence of glaucoma." })).toBe(false);
  });

  it("needs only the statistical methods for the statistical plan to count as done", () => {
    expect(sectionStatus("statistics", buildInitialSnapshot(version({ statistical_methods: "Logistic regression." }), [primary], [], null), [])).toBe("consistent");
  });
});
