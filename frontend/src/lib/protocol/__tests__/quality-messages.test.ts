import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cleanObjectiveSizes } from "../objective-sample-size";
import { STUDY_DESIGN_OPTIONS } from "../options";
import { buildInitialSnapshot, runTier1Checks, runTier2Checks, sectionLabelFor, visibleSections, type QualitySnapshot } from "../quality";
import type { ProtocolVersionRow, VariableRole, VariableRow, VariableType } from "../types";

// The Checks panel's messages name a section as the side list does. The numbers in that list move when a study design hides sections,
// so a number in a message would send people to the wrong section.

const variable = (variable_name: string, variable_type: VariableType, role: VariableRole) => ({ id: variable_name, variable_name, variable_type, role }) as VariableRow;
const MYOPIA = variable("Myopia", "binary", "outcome");
const SPHERE = variable("Spherical equivalent", "continuous", "outcome");
const AGE = variable("Age", "continuous", "covariate");
const SEX = variable("Sex", "categorical", "covariate");
const REF = "11111111-1111-4111-8111-111111111111";
const OBJECTIVE = { objective_type: "primary" as const, description: "To find out how common myopia is", ref: REF };

const snapshot = (study_design: string, answers: Partial<QualitySnapshot>): QualitySnapshot => ({ ...buildInitialSnapshot({ study_design } as ProtocolVersionRow, [], []), ...answers });
/** What a person sees: the panel leaves out the checks of sections the design hides (quality-panel.tsx). */
const shown = (s: QualitySnapshot) => [...runTier1Checks(s), ...runTier2Checks(s)].filter((i) => visibleSections(s.study_design).includes(i.section));
/** The sections a message names, such as "Sample size" in "The Sample size section is powered to compare means". */
const named = (message: string) => [...message.matchAll(/\b[Tt]he ([A-Z][a-z ]*?) section\b/g)].map((m) => m[1]);

/** Every check, with answers that set it off in a cross-sectional study. */
const CHECKS: [id: string, answers: Partial<QualitySnapshot>][] = [
  ["ss-no-outcome", { calculated_sample_size: 427 }],
  ["ss-type-Myopia", { sample_size_inputs: { design_type: "two_means" }, variables: [MYOPIA] }],
  ["ss-type-Spherical equivalent", { sample_size_inputs: { design_type: "two_proportions" }, variables: [SPHERE] }],
  ["stat-unmentioned-Age", { statistical_methods: "Frequencies.", variables: [AGE] }],
  ["design-vs-analysis-survival", { statistical_methods: "Kaplan-Meier curves." }],
  ["test-mismatch-Spherical equivalent", { statistical_methods: "The chi-square test.", variables: [SPHERE] }],
  ["test-mismatch-Myopia", { statistical_methods: "The t-test.", variables: [MYOPIA] }],
  ["objective-no-analysis", { objectives: [OBJECTIVE] }],
  ["ss-analysis-mismatch", { statistical_methods: "The t-test.", sample_size_inputs: { design_type: "two_proportions" } }],
  ["ss-analysis-mismatch", { statistical_methods: "The chi-square test.", sample_size_inputs: { design_type: "two_means" } }],
  ["no-data-collection-method", { variables: [MYOPIA] }],
  ["epv-logistic", { statistical_methods: "Logistic regression.", calculated_sample_size: 20, sample_size_inputs: { design_type: "single_proportion", expected_proportion: 0.5 }, variables: [AGE, SEX] }],
  ["spp-linear", { statistical_methods: "Linear regression.", calculated_sample_size: 20, variables: [AGE, SEX] }],
  ["chi-square-small-cells", { statistical_methods: "The chi-square test.", calculated_sample_size: 20, sample_size_inputs: { design_type: "two_proportions", proportion_group1: 0.1, proportion_group2: 0.3 } }],
  ["enrollment-below-target", { calculated_sample_size: 427, current_enrollment: 50 }],
  ["ss-formula-General objective", {
    objectives: [OBJECTIVE], objective_sample_sizes: cleanObjectiveSizes({ calcs: { [REF]: { method: "single_mean", inputs: {} } } }),
    analysis_plan: [{ objective_ref: REF, outcome: "Myopia", exposure: "", method: "Chi-square test" }],
  }],
  ["missing-data-not-addressed", { statistical_methods: "Frequencies." }],
];

describe("check messages", () => {
  it.each(CHECKS)("%s gives no section number", (id, answers) => {
    const issue = shown(snapshot("Descriptive cross-sectional study", answers)).find((i) => i.id === id);
    expect(issue, "the answers in CHECKS should set this check off").toBeDefined();
    expect(`${issue!.message} ${issue!.detail ?? ""}`).not.toMatch(/\bsections?\s*\d/i);
  });

  it("are all covered by CHECKS", () => {
    const ids = [...readFileSync(join(__dirname, "../quality.ts"), "utf8").matchAll(/\bid: ["`]([a-z-]+)/g)].map((m) => m[1]);
    expect(ids.length).toBeGreaterThanOrEqual(CHECKS.length);
    for (const id of ids) expect(CHECKS.some(([c]) => c.startsWith(id)), `add answers that set off "${id}" to CHECKS`).toBe(true);
  });

  it("name only sections in the side list of the chosen design, by the names used there", () => {
    const everywhere = new Set<string>();
    for (const design of ["", ...STUDY_DESIGN_OPTIONS.flatMap((g) => g.options)]) {
      const sideList = visibleSections(design).map((k) => sectionLabelFor(k, design));
      for (const [, answers] of CHECKS) {
        for (const { message } of shown(snapshot(design, answers))) {
          for (const name of named(message)) { everywhere.add(name); expect(sideList, `${design || "no design yet"}: ${message}`).toContain(name); }
          if (!sideList.includes("Statistical plan")) expect(message, design).not.toMatch(/statistical plan/i);
        }
      }
    }
    expect([...everywhere].sort()).toEqual(["Data collection", "Objectives", "Sample size", "Statistical plan", "Study identity", "Synthesis and statistics", "Variables"]);
  });

  it("use the design's own name for a section", () => {
    const messages = (design: string) => [{ objectives: [OBJECTIVE] }, { statistical_methods: "A random-effects model." }].flatMap((a) => shown(snapshot(design, a)).map((i) => i.message));
    expect(messages("Systematic review")).toEqual([
      "The Objectives section states a primary objective, but the Synthesis and statistics section does not say yet how it will be analysed.",
      "The Synthesis and statistics section doesn't say how missing data will be handled (e.g. complete-case analysis, multiple imputation).",
    ]);
  });

  it("leave out variables kept from an earlier design when the chosen one has no Variables section", () => {
    const kept = { variables: [SPHERE, AGE, SEX], calculated_sample_size: 20, statistical_methods: "Linear regression. Missing data are described." };
    expect(shown(snapshot("Analytical cross-sectional study", kept)).map((i) => i.id)).toEqual(["stat-unmentioned-Age", "stat-unmentioned-Sex", "no-data-collection-method", "spp-linear"]);
    expect(shown(snapshot("Systematic review", kept))).toEqual([]);
    expect(shown(snapshot("Phenomenological study", kept))).toEqual([]);
  });
});
