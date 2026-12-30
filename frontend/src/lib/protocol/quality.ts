import type { ObjectiveRow, ObjectiveType, ProtocolVersionRow, VariableRow, VariableType } from "./types";
import type { SampleSizeInput } from "./sample-size";
import { CATEGORICAL_DESIGNS, CONTINUOUS_DESIGNS } from "./sample-size";
import { cleanDesignDetails, designFamily, fieldsForDesign, needsSampleSizeCalculation, type DesignFamily } from "./design-details";
import { cleanBackground, missingBackground, type Background } from "./background";
import { cleanAnalysisPlan, type PlannedAnalysis } from "./objective-links";
import { cleanSites, sitesText, type StudySite } from "./sites";
import { cleanObjectiveSizes, formulaMismatches, type ObjectiveSizes } from "./objective-sample-size";

export const SECTION_KEYS = [
  "identity",
  "background",
  "objectives",
  "population",
  "design",
  "variables",
  "statistics",
  "sample_size",
  "data_collection",
  "ethics",
] as const;

export type SectionKey = (typeof SECTION_KEYS)[number];

export const SECTION_LABELS: Record<SectionKey, string> = {
  identity: "Study identity",
  background: "Background and scope",
  objectives: "Objectives",
  population: "Population",
  design: "Design details",
  variables: "Variables",
  statistics: "Statistical plan",
  sample_size: "Sample size",
  data_collection: "Data collection",
  ethics: "Ethics",
};

/**
 * Sections a design does not use. A case report has no eligibility criteria, variables, statistical plan or sample size; a
 * qualitative study has no variables list, statistical plan or sample size calculation; a review has no variables list, sample size
 * or primary data collection. Hidden sections keep their answers and are left out of completion and the quality checks.
 */
const HIDDEN_SECTIONS: Partial<Record<DesignFamily, SectionKey[]>> = {
  // A case report's introduction is its "reason for reporting" design field, so it has no background section either.
  case_report: ["background", "objectives", "population", "variables", "statistics", "sample_size", "data_collection"],
  qualitative: ["variables", "statistics", "sample_size"],
  systematic_review: ["variables", "sample_size", "data_collection"],
  narrative_review: ["variables", "statistics", "sample_size", "data_collection"],
};

/** Section names that read better for a design, such as "Case details" for a case report. */
const LABEL_FOR_DESIGN: Partial<Record<DesignFamily, Partial<Record<SectionKey, string>>>> = {
  case_report: { design: "Case details", ethics: "Ethics and consent" },
  systematic_review: { population: "Eligibility criteria", design: "Review methods", statistics: "Synthesis and statistics" },
  narrative_review: { population: "Scope", design: "Review approach" },
  qualitative: { population: "Participants" },
};

/** The sections shown for a study design, in order. With no design chosen yet, every section shows. */
export function visibleSections(studyDesign: string | null | undefined): SectionKey[] {
  const fam = designFamily(studyDesign);
  const hidden = new Set(fam ? HIDDEN_SECTIONS[fam] ?? [] : []);
  return SECTION_KEYS.filter((k) => !hidden.has(k));
}

/** Sections the current design hides. */
export function hiddenSections(studyDesign: string | null | undefined): SectionKey[] {
  const shown = new Set(visibleSections(studyDesign));
  return SECTION_KEYS.filter((k) => !shown.has(k));
}

export function sectionLabelFor(key: SectionKey, studyDesign: string | null | undefined): string {
  const fam = designFamily(studyDesign);
  return (fam && LABEL_FOR_DESIGN[fam]?.[key]) || SECTION_LABELS[key];
}

export type SectionStatus = "consistent" | "warnings" | "incomplete";

/** Everything a quality check needs, mirrored live from each section's in-progress (not necessarily saved) state. */
export type QualitySnapshot = {
  study_title: string;
  study_design: string;
  research_question: string;
  objectives: { objective_type: ObjectiveType; description: string; ref?: string | null; research_question?: string | null }[];
  target_population: string;
  setting: string;
  inclusion_criteria: string[];
  exclusion_criteria: string[];
  variables: VariableRow[];
  statistical_methods: string;
  primary_analysis: string;
  significance_level: number | null;
  sample_size_inputs: Partial<SampleSizeInput> | null;
  calculated_sample_size: number | null;
  current_enrollment: number | null;
  data_collection_methods: string;
  data_sources: string;
  data_management_plan: string;
  ethical_approval_body: string;
  consent_process: string;
  /** Design-specific answers (lib/protocol/design-details.ts). */
  design_details?: Record<string, string>;
  /** Not checked by the quality rules; carried so AI suggestions know where the study runs. */
  site?: string;
  /** Background, problem and justification fields (lib/protocol/background.ts), and the scope of the study. */
  background?: Background;
  scope?: string;
  /** Planned analyses, each tied to an objective (lib/protocol/objective-links.ts). */
  analysis_plan?: PlannedAnalysis[];
  /** Study sites with their countries (lib/protocol/sites.ts); `site` holds them as one line of text. */
  sites?: StudySite[];
  /** One sample size calculation per objective (lib/protocol/objective-sample-size.ts). */
  objective_sample_sizes?: ObjectiveSizes;
};

export function buildInitialSnapshot(
  version: ProtocolVersionRow,
  objectives: ObjectiveRow[],
  variables: VariableRow[],
  currentEnrollment: number | null = null,
): QualitySnapshot {
  const sampleSizeInputs = version.sample_size_inputs as Partial<SampleSizeInput> | null;
  return {
    study_title: version.study_title ?? "",
    study_design: version.study_design ?? "",
    // All sites with their cities and countries, so AI suggestions know where the study runs.
    site: sitesText(cleanSites(version.sites, version.site)) || (version.site ?? ""),
    research_question: version.research_question ?? "",
    objectives: objectives.map((o) => ({ objective_type: o.objective_type, description: o.description, ref: o.ref ?? null, research_question: o.research_question ?? null })),
    target_population: version.target_population ?? "",
    setting: version.setting ?? "",
    inclusion_criteria: version.inclusion_criteria ?? [],
    exclusion_criteria: version.exclusion_criteria ?? [],
    variables,
    statistical_methods: version.statistical_methods ?? "",
    primary_analysis: version.primary_analysis ?? "",
    significance_level: version.significance_level,
    sample_size_inputs: sampleSizeInputs,
    calculated_sample_size: version.calculated_sample_size,
    current_enrollment: currentEnrollment,
    data_collection_methods: version.data_collection_methods ?? "",
    data_sources: version.data_sources ?? "",
    data_management_plan: version.data_management_plan ?? "",
    ethical_approval_body: version.ethical_approval_body ?? "",
    consent_process: version.consent_process ?? "",
    design_details: cleanDesignDetails(version.design_details),
    background: cleanBackground(version.background),
    scope: version.scope ?? "",
    analysis_plan: cleanAnalysisPlan(version.analysis_plan),
    sites: cleanSites(version.sites, version.site),
    objective_sample_sizes: cleanObjectiveSizes(version.objective_sample_sizes),
  };
}

export type QualityIssue = {
  id: string;
  section: SectionKey;
  tier: 1 | 2 | 3;
  message: string;
  detail?: string;
};

const CATEGORICAL_VARIABLE_TYPES: VariableType[] = ["categorical", "binary", "ordinal"];
const CONTINUOUS_VARIABLE_TYPES: VariableType[] = ["continuous"];

// Keyword dictionaries used for the free-text cross-checks below. These are heuristic
// (substring matches on the statistical plan's free text), not NLP -- deliberately conservative
// so they only fire on clear, named mismatches rather than guessing intent.
const CATEGORICAL_TEST_KEYWORDS = [
  "chi-square",
  "chi square",
  "chi-squared",
  "chi2",
  "fisher's exact",
  "fisher exact",
  "logistic regression",
];
const CONTINUOUS_TEST_KEYWORDS = [
  "t-test",
  "t test",
  "paired t-test",
  "anova",
  "linear regression",
  "pearson correlation",
  "pearson's correlation",
];
const SURVIVAL_KEYWORDS = [
  "survival analysis",
  "kaplan-meier",
  "kaplan meier",
  "cox regression",
  "cox proportional",
  "time-to-event",
  "time to event",
];
const CROSS_SECTIONAL_DESIGN_KEYWORDS = ["cross-sectional", "cross sectional"];

function findKeyword(haystack: string, needles: string[]): string | null {
  const lower = haystack.toLowerCase();
  return needles.find((n) => lower.includes(n)) ?? null;
}

/**
 * The variables the checks look at. A design without a Variables section keeps the ones entered under an earlier design, but they are
 * not checked: the message would send people to a section they do not have.
 */
const checkedVariables = (s: QualitySnapshot) => (visibleSections(s.study_design).includes("variables") ? s.variables : []);

/**
 * Tier 1: deterministic structural consistency checks. Pure function of the
 * snapshot -- no AI, no network, safe to re-run on every keystroke.
 */
export function runTier1Checks(s: QualitySnapshot): QualityIssue[] {
  const issues: QualityIssue[] = [];
  // Messages name a section as the side list does. They never give its number, which moves when a design hides sections.
  const section = (key: SectionKey) => `${sectionLabelFor(key, s.study_design)} section`;
  const variables = checkedVariables(s);
  const analysisText = `${s.statistical_methods} ${s.primary_analysis}`.trim();
  const outcomeVars = variables.filter((v) => v.role === "outcome");
  const covariateVars = variables.filter((v) => v.role === "covariate" || v.role === "exposure");

  // 1. Sample size calculated but no outcome variable declared to match it against.
  if (s.calculated_sample_size != null && outcomeVars.length === 0) {
    issues.push({
      id: "ss-no-outcome",
      section: "sample_size",
      tier: 1,
      message: `A sample size has been calculated, but no variable in the ${section("variables")} is tagged "outcome".`,
      detail: "Tag the variable your sample size is powered to detect so the two sections stay traceable to each other.",
    });
  }

  // Outcome variable type vs. sample size design (proportions imply categorical, means imply continuous).
  const designType = s.sample_size_inputs?.design_type;
  if (designType && outcomeVars.length > 0) {
    const wantsContinuous = CONTINUOUS_DESIGNS.includes(designType);
    const wantsCategorical = CATEGORICAL_DESIGNS.includes(designType);
    for (const v of outcomeVars) {
      if (wantsContinuous && !CONTINUOUS_VARIABLE_TYPES.includes(v.variable_type)) {
        issues.push({
          id: `ss-type-${v.id}`,
          section: "sample_size",
          tier: 1,
          message: `The ${section("sample_size")} is powered to compare means, but outcome variable "${v.variable_name}" is ${v.variable_type}, not continuous.`,
        });
      }
      if (wantsCategorical && !CATEGORICAL_VARIABLE_TYPES.includes(v.variable_type)) {
        issues.push({
          id: `ss-type-${v.id}`,
          section: "sample_size",
          tier: 1,
          message: `The ${section("sample_size")} is powered to compare proportions, but outcome variable "${v.variable_name}" is ${v.variable_type}, not categorical.`,
        });
      }
    }
  }

  // 2. A declared exposure/covariate variable that the statistical plan never mentions by name.
  if (analysisText) {
    const lowerAnalysis = analysisText.toLowerCase();
    for (const v of covariateVars) {
      if (v.variable_name.trim() && !lowerAnalysis.includes(v.variable_name.toLowerCase())) {
        issues.push({
          id: `stat-unmentioned-${v.id}`,
          section: "statistics",
          tier: 1,
          message: `"${v.variable_name}" is tagged as ${v.role} in the ${section("variables")} but isn't mentioned in your statistical plan.`,
          detail: "Make sure the analysis actually accounts for every exposure/covariate you've declared.",
        });
      }
    }
  }

  // 3. Study design vs. analysis method -- e.g. cross-sectional design with survival analysis.
  if (s.study_design && analysisText) {
    const isCrossSectional = findKeyword(s.study_design, CROSS_SECTIONAL_DESIGN_KEYWORDS);
    const isSurvival = findKeyword(analysisText, SURVIVAL_KEYWORDS);
    if (isCrossSectional && isSurvival) {
      issues.push({
        id: "design-vs-analysis-survival",
        section: "statistics",
        tier: 1,
        message: `The ${section("identity")} describes a cross-sectional design, but the ${section("statistics")} mentions survival/time-to-event analysis, which needs follow-up over time.`,
      });
    }
  }

  // 4. Outcome variable type vs. the statistical test named in the plan.
  if (analysisText) {
    const categoricalTest = findKeyword(analysisText, CATEGORICAL_TEST_KEYWORDS);
    const continuousTest = findKeyword(analysisText, CONTINUOUS_TEST_KEYWORDS);
    for (const v of outcomeVars) {
      if (categoricalTest && !continuousTest && CONTINUOUS_VARIABLE_TYPES.includes(v.variable_type)) {
        issues.push({
          id: `test-mismatch-${v.id}`,
          section: "statistics",
          tier: 1,
          message: `The ${section("statistics")} mentions "${categoricalTest}", a test for categorical data, but outcome variable "${v.variable_name}" is continuous.`,
        });
      }
      if (continuousTest && !categoricalTest && CATEGORICAL_VARIABLE_TYPES.includes(v.variable_type)) {
        issues.push({
          id: `test-mismatch-${v.id}`,
          section: "statistics",
          tier: 1,
          message: `The ${section("statistics")} mentions "${continuousTest}", a test for continuous data, but outcome variable "${v.variable_name}" is ${v.variable_type}.`,
        });
      }
    }
  }

  // 5. A primary objective with no analysis: no statistical methods, no analysis planned for it, and no primary analysis from an
  // earlier draft (the separate primary analysis box became part of the statistical methods and the per-objective plan).
  const primaries = s.objectives.filter((o) => o.objective_type === "primary" && o.description.trim());
  const planned = (o: (typeof s.objectives)[number]) => !!o.ref && (s.analysis_plan ?? []).some((a) => a.objective_ref === o.ref && (a.method.trim() || a.outcome.trim()));
  if (primaries.length && !s.statistical_methods?.trim() && !s.primary_analysis?.trim() && !primaries.some(planned)) {
    issues.push({
      id: "objective-no-analysis",
      section: "statistics",
      tier: 1,
      message: `The ${section("objectives")} states a primary objective, but the ${section("statistics")} does not say yet how it will be analysed.`,
    });
  }

  // 6. Sample size design vs. the analysis method named in the plan.
  if (designType && analysisText) {
    const categoricalTest = findKeyword(analysisText, CATEGORICAL_TEST_KEYWORDS);
    const continuousTest = findKeyword(analysisText, CONTINUOUS_TEST_KEYWORDS);
    if (CATEGORICAL_DESIGNS.includes(designType) && continuousTest && !categoricalTest) {
      issues.push({
        id: "ss-analysis-mismatch",
        section: "sample_size",
        tier: 1,
        message: `The ${section("sample_size")} is powered for a proportions comparison, but the ${section("statistics")} describes "${continuousTest}", typically used for continuous outcomes.`,
      });
    }
    if (CONTINUOUS_DESIGNS.includes(designType) && categoricalTest && !continuousTest) {
      issues.push({
        id: "ss-analysis-mismatch",
        section: "sample_size",
        tier: 1,
        message: `The ${section("sample_size")} is powered for a means comparison, but the ${section("statistics")} describes "${categoricalTest}", typically used for categorical outcomes.`,
      });
    }
  }

  // 7. Variables declared but no data collection method specified.
  if (variables.length > 0 && !s.data_collection_methods.trim()) {
    issues.push({
      id: "no-data-collection-method",
      section: "data_collection",
      tier: 1,
      message: `You've declared ${variables.length} variable${variables.length === 1 ? "" : "s"}, but the ${section("data_collection")} doesn't say how data will be collected.`,
    });
  }

  return issues;
}

const MISSING_DATA_KEYWORDS = [
  "missing data",
  "missing value",
  "imputation",
  "complete case",
  "complete-case",
  "listwise deletion",
  "multiple imputation",
];

/** A rough overall outcome prevalence, for rule-of-thumb power calculations only. */
function estimateOutcomeProportion(inputs: Partial<SampleSizeInput> | null): number | null {
  if (!inputs) return null;
  if (inputs.design_type === "single_proportion" && inputs.expected_proportion != null) {
    return inputs.expected_proportion;
  }
  if (
    inputs.design_type === "two_proportions" &&
    inputs.proportion_group1 != null &&
    inputs.proportion_group2 != null
  ) {
    return (inputs.proportion_group1 + inputs.proportion_group2) / 2;
  }
  if (inputs.design_type === "cross_sectional_or" && inputs.baseline_proportion != null && inputs.odds_ratio != null) {
    const p0 = inputs.baseline_proportion;
    const p1 = (inputs.odds_ratio * p0) / (1 - p0 + inputs.odds_ratio * p0);
    return (p0 + p1) / 2;
  }
  if (inputs.design_type === "cohort_rr" && inputs.baseline_proportion != null && inputs.relative_risk != null) {
    const p0 = inputs.baseline_proportion;
    const p1 = p0 * inputs.relative_risk;
    return (p0 + p1) / 2;
  }
  return null;
}

/**
 * Tier 2: published statistical rules of thumb, run on the numbers the student
 * entered. Still deterministic (formulas, not AI) -- each warning names the
 * rule and threshold so it's educational, not just a red flag.
 */
export function runTier2Checks(s: QualitySnapshot): QualityIssue[] {
  const issues: QualityIssue[] = [];
  const analysisText = `${s.statistical_methods} ${s.primary_analysis}`.trim();
  const lowerAnalysis = analysisText.toLowerCase();
  const predictorCount = checkedVariables(s).filter((v) => v.role === "covariate" || v.role === "exposure").length;
  const n = s.calculated_sample_size;
  const inputs = s.sample_size_inputs;

  // Events per variable for logistic regression (Peduzzi et al., 1996: >=10 events per predictor).
  if (lowerAnalysis.includes("logistic regression") && n != null && predictorCount > 0) {
    const proportion = estimateOutcomeProportion(inputs);
    if (proportion != null) {
      const impliedEvents = n * proportion;
      const epv = impliedEvents / predictorCount;
      if (epv < 10) {
        issues.push({
          id: "epv-logistic",
          section: "statistics",
          tier: 2,
          message: `About ${epv.toFixed(1)} events per variable for your logistic regression (≈${Math.round(impliedEvents)} expected events ÷ ${predictorCount} predictors). Published guidance recommends at least 10 events per predictor (Peduzzi et al., 1996).`,
          detail: "Consider reducing the number of predictors or increasing your sample size.",
        });
      }
    }
  }

  // Subjects per predictor for linear regression (common guidance: ~10-15 per predictor).
  if (lowerAnalysis.includes("linear regression") && n != null && predictorCount > 0) {
    const perPredictor = n / predictorCount;
    if (perPredictor < 15) {
      issues.push({
        id: "spp-linear",
        section: "statistics",
        tier: 2,
        message: `About ${perPredictor.toFixed(1)} subjects per predictor for your linear regression (${n} ÷ ${predictorCount}). Common guidance recommends at least 10-15 subjects per predictor.`,
      });
    }
  }

  // Chi-square: warn if expected cell counts in a 2x2 table are likely under 5.
  const usesChiSquare = ["chi-square", "chi square", "chi-squared", "chi2"].some((k) => lowerAnalysis.includes(k));
  if (usesChiSquare && inputs?.design_type === "two_proportions" && n != null) {
    const nPerGroup = n / 2;
    const p1 = inputs.proportion_group1 ?? 0.5;
    const p2 = inputs.proportion_group2 ?? 0.5;
    const expectedCells = [nPerGroup * p1, nPerGroup * (1 - p1), nPerGroup * p2, nPerGroup * (1 - p2)];
    if (expectedCells.some((c) => c < 5)) {
      issues.push({
        id: "chi-square-small-cells",
        section: "sample_size",
        tier: 2,
        message: "At least one expected cell count in your 2x2 table is likely under 5, based on your planned group sizes and proportions. The chi-square approximation is unreliable below that; consider Fisher's exact test instead.",
      });
    }
  }

  // Achieved vs. planned enrollment.
  if (n != null && s.current_enrollment != null && s.current_enrollment > 0 && s.current_enrollment < n) {
    const pctOfTarget = Math.round((s.current_enrollment / n) * 100);
    issues.push({
      id: "enrollment-below-target",
      section: "sample_size",
      tier: 2,
      message: `Current enrollment (${s.current_enrollment}) is ${pctOfTarget}% of your calculated sample size (${n}). Falling short of target reduces your power to detect the effect you planned for.`,
    });
  }

  // Each objective's sample size formula against the planned analysis tied to that objective (reorganisation plan, PR 10).
  if (s.objective_sample_sizes) {
    for (const m of formulaMismatches(s.objectives, s.objective_sample_sizes, s.analysis_plan ?? [])) {
      issues.push({
        id: `ss-formula-${m.label}`,
        section: "sample_size",
        tier: 2,
        message: `${m.label}'s sample size uses ${m.method.toLowerCase()}, but its planned analysis is ${m.analysis}.`,
        detail: "Check that the formula matches how this objective will be analysed.",
      });
    }
  }

  // Missing-data handling.
  if (s.statistical_methods.trim() && !MISSING_DATA_KEYWORDS.some((k) => lowerAnalysis.includes(k))) {
    issues.push({
      id: "missing-data-not-addressed",
      section: "statistics",
      tier: 2,
      message: `The ${sectionLabelFor("statistics", s.study_design)} section doesn't say how missing data will be handled (e.g. complete-case analysis, multiple imputation).`,
    });
  }

  return issues;
}

function sectionHasContent(key: SectionKey, s: QualitySnapshot): boolean {
  switch (key) {
    case "identity":
      return !!(s.study_title.trim() && s.study_design.trim());
    case "background":
      return missingBackground(s.background).length === 0;
    case "objectives":
      return !!(s.research_question.trim() && s.objectives.some((o) => o.description.trim()));
    case "population":
      return !!(
        s.target_population.trim() &&
        (s.inclusion_criteria.some((c) => c.trim()) || s.exclusion_criteria.some((c) => c.trim()))
      );
    case "variables":
      return s.variables.length > 0;
    case "statistics":
      return !!s.statistical_methods.trim();
    case "design": {
      const fields = fieldsForDesign(s.study_design).filter((f) => f.required);
      return fields.length > 0 && fields.every((f) => !!s.design_details?.[f.key]?.trim());
    }
    case "sample_size":
      return s.calculated_sample_size != null || !needsSampleSizeCalculation(s.study_design);
    case "data_collection":
      return !!s.data_collection_methods.trim();
    case "ethics":
      return !!(s.ethical_approval_body.trim() && s.consent_process.trim());
  }
}

export function sectionStatus(key: SectionKey, snapshot: QualitySnapshot, issues: QualityIssue[]): SectionStatus {
  if (!sectionHasContent(key, snapshot)) return "incomplete";
  if (issues.some((i) => i.section === key)) return "warnings";
  return "consistent";
}
