import { draftFromVariables } from "@/lib/protocol/framework";
import { standardDeclaration } from "@/lib/protocol/front-matter";
import type { PlannedAnalysis } from "@/lib/protocol/objective-links";
import type { ObjectiveSizes } from "@/lib/protocol/objective-sample-size";
import type { VariableRow } from "@/lib/protocol/types";
import type { ProtocolSnapshot } from "@/lib/writing/protocol-blocks";

// The made-up study behind every visual on the feature pages, and in the site's recordings and pictures: "Myopia among school children in
// Kampala", by "Demo Researcher". No child, school or result here is real. The visuals are drawn from what the app's own code answers when
// it is given this study (./protocol.ts, ./analysis.ts, ./writing.ts), so they cannot show something the app does not do.

export const DEMO_TITLE = "Myopia among school children in Kampala";
export const DEMO_RESEARCHER = "Demo Researcher";

/** The objectives' own ids, which the variables, the planned analyses and the sample sizes point to. */
export const REF = {
  general: "a1b2c3d4-0000-4000-8000-000000000001",
  prevalence: "a1b2c3d4-0000-4000-8000-000000000002",
  sexes: "a1b2c3d4-0000-4000-8000-000000000003",
  factors: "a1b2c3d4-0000-4000-8000-000000000004",
} as const;

export const DEMO_OBJECTIVES = [
  { objective_type: "primary" as const, ref: REF.general, description: "To describe myopia among primary school children in Kampala, and what is associated with it", research_question: "How common is myopia among primary school children in Kampala, and what is associated with it?" },
  { objective_type: "secondary" as const, ref: REF.prevalence, description: "To find out how common myopia is", research_question: "What proportion of the children have myopia?" },
  { objective_type: "secondary" as const, ref: REF.sexes, description: "To compare refractive error between boys and girls", research_question: "Does the average refractive error differ between boys and girls?" },
  { objective_type: "secondary" as const, ref: REF.factors, description: "To identify factors associated with myopia, including time outdoors and close work", research_question: "Which factors are associated with myopia?" },
];

const variable = (n: number, v: Pick<VariableRow, "variable_name" | "variable_slug" | "variable_type" | "role" | "objective_refs"> & Partial<VariableRow>): VariableRow => ({
  id: `11111111-2222-4333-8444-0000000000${String(n).padStart(2, "0")}`, unit: null, value_labels: null, measurement_timepoint: null, description: null, display_order: n, variable_group: null, ...v,
});

export const DEMO_VARIABLES: VariableRow[] = [
  variable(1, { variable_name: "Myopia", variable_slug: "myopia", variable_type: "binary", role: "outcome", value_labels: { 0: "No", 1: "Yes" }, objective_refs: [REF.prevalence, REF.factors] }),
  variable(2, { variable_name: "Refractive error", variable_slug: "refractive_error", variable_type: "continuous", role: "outcome", unit: "dioptres", objective_refs: [REF.sexes] }),
  variable(3, { variable_name: "Age", variable_slug: "age", variable_type: "continuous", role: "covariate", unit: "years", variable_group: "Child", objective_refs: [REF.factors] }),
  variable(4, { variable_name: "Sex", variable_slug: "sex", variable_type: "categorical", role: "covariate", value_labels: { 1: "Girl", 2: "Boy" }, variable_group: "Child", objective_refs: [REF.sexes, REF.factors] }),
  variable(5, { variable_name: "Time outdoors", variable_slug: "time_outdoors", variable_type: "continuous", role: "exposure", unit: "hours a day", variable_group: "Habits", objective_refs: [REF.factors] }),
  variable(6, { variable_name: "Close work", variable_slug: "close_work", variable_type: "continuous", role: "exposure", unit: "hours a day", variable_group: "Habits", objective_refs: [REF.factors] }),
  variable(7, { variable_name: "Parent with myopia", variable_slug: "parent_myopia", variable_type: "binary", role: "exposure", value_labels: { 0: "No", 1: "Yes" }, variable_group: "Family", objective_refs: [REF.factors] }),
];

export const DEMO_PLAN: PlannedAnalysis[] = [
  { objective_ref: REF.prevalence, outcome: "myopia", exposure: "", method: "Frequency tables", method_id: "frequencies" },
  { objective_ref: REF.sexes, outcome: "refractive_error", exposure: "sex", method: "Independent-samples t-test", method_id: "ttest_ind" },
  { objective_ref: REF.factors, outcome: "myopia", exposure: "time_outdoors", method: "Binary logistic regression", method_id: "logistic_regression" },
];

/** One calculation for each objective; the largest sets the study's size. */
export const DEMO_SIZES: ObjectiveSizes = {
  calcs: {
    [REF.prevalence]: { method: "single_proportion", inputs: { p: 0.5, d: 0.05, conf: 0.95 } },
    [REF.sexes]: { method: "two_means", inputs: { delta: 0.3, sd: 0.9, conf: 0.95, power: 0.8, ratio: 1 } },
    [REF.factors]: { method: "odds_ratio", inputs: { p0: 0.3, or: 2, conf: 0.95, power: 0.8, ratio: 1 } },
  },
  adjust: { nonresponse: 0.1, deff: 1, population: 0 },
};

/** What happened to the protocol after it was written: the version sent to the committee, its approval, and one change since. `version` is the one in force. */
export const DEMO_HISTORY = {
  version: 2,
  registered: "2026-01-12", approved: "2026-01-26", reference: "SAMPLE-REC-2026-014",
  amendment: { on: "2026-03-09", reason: "One more school, to reach the sample size", approved: "2026-03-23" },
};

/** A date as the app writes it, for example "12 January 2026". */
export const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** The protocol as the app holds it. */
export const DEMO_PROTOCOL: ProtocolSnapshot = {
  version: 1,
  study_title: `${DEMO_TITLE}: a cross-sectional study`,
  study_design: "Analytical cross-sectional study",
  principal_investigator_name: DEMO_RESEARCHER,
  research_question: "How common is myopia among primary school children in Kampala, and what is associated with it?",
  site: "Primary schools in Kampala",
  sites: [{ name: "Primary schools in Kampala", country: "UG", city: "Kampala", sample_size: 428 }],
  setting: "Primary schools in Kampala, Uganda",
  anticipated_start_date: "2026-02-02",
  anticipated_end_date: "2026-11-13",
  scope: "Children in primary four to primary seven at the selected schools, over one school year.",
  background: {
    burden: "Myopia (short-sightedness) is a common cause of poor distance vision in school children. Most of it can be corrected with spectacles.",
    known: "Long hours of close work and little time outdoors have both been linked with myopia in school children.",
    problem: "A child who cannot see the board clearly may fall behind in class without anyone knowing why.",
    gap: "There are few recent figures for primary schools in Kampala, and little is known about the habits that go with myopia there.",
    justification: "The results will show how many children need spectacles, and which classes to screen first.",
  },
  target_population: "Children aged 9 to 14 years who attend primary school in Kampala",
  inclusion_criteria: ["In primary four to primary seven at a selected school", "Consent from a parent or guardian, and the child's own assent"],
  exclusion_criteria: ["An eye infection or injury on the day of the examination"],
  design_details: {
    sampling_technique: "Multistage sampling",
    recruitment_procedure: "Schools are chosen first, then classes, then children from each class list.",
    outcome_definition: "Myopia: a refractive error of -0.50 dioptres or less in the worse eye, measured after drops that relax the focus of the eye.",
    tools_and_training: "The questionnaire is tried out in one school outside the sample, and the examiners are trained together.",
  },
  statistical_methods: "The prevalence of myopia is given with its 95% confidence interval. Refractive error is compared between boys and girls with the t-test. Age, sex, time outdoors, close work and a parent with myopia go into a logistic regression model. Records with missing values are counted and left out of the model.",
  primary_analysis: "Prevalence of myopia with its 95% confidence interval",
  significance_level: 0.05,
  analysis_software: "ToProt Data Studio",
  analysis_plan: DEMO_PLAN,
  sample_size_method: "single_proportion",
  calculated_sample_size: 428,
  objective_sample_sizes: DEMO_SIZES,
  data_collection_methods: "A questionnaire for the child and the parent, then a vision test and an eye examination at school.",
  ethical_approval_body: "The research ethics committee of the researcher's university",
  consent_process: "Parents or guardians sign a consent form, and each child agrees before the examination.",
  data_sources: "The questionnaire, the vision test and the eye examination.",
  data_management_plan: "Answers are entered in ToProt, checked each week and kept without the children's names. Only the research team can open them.",
  risks_and_benefits: "The drops can sting and blur near vision for a few hours, and parents are told this beforehand. Every child who needs spectacles is referred to an eye clinic.",
  confidentiality_plan: "Each child has a study number. The list that links numbers to names is locked away and destroyed when the study ends.",
  conceptual_framework: draftFromVariables(DEMO_VARIABLES),
  front_matter: {
    institution: "Sample University\nDepartment of Eye Health", statement: "A research proposal submitted in partial fulfilment of the requirements for a master's degree.", date: "November 2025",
    supervisors: [{ name: "Demo Supervisor" }],
    declaration: standardDeclaration(DEMO_RESEARCHER),
    abstract: "Myopia is a common cause of poor distance vision in school children, and many children do not know they have it. This study will measure how common it is among primary school children in Kampala, and whether time outdoors, close work and a parent with myopia are associated with it.",
    abbreviations: [{ short: "CI", meaning: "Confidence interval" }, { short: "D", meaning: "Dioptres" }, { short: "REC", meaning: "Research ethics committee" }],
    definitions: [{ term: "Myopia", definition: "A refractive error of -0.50 dioptres or less in the worse eye." }, { term: "Close work", definition: "Reading, writing or using a screen at arm's length or nearer, in hours a day." }],
  },
  study_limitations: "The study measures everything at one time, so it cannot show which came first.",
  dissemination_plan: "Results go to the schools, the parents and the city's eye health team, and are submitted to a journal.",
  budget: { currency: "UGX", items: [
    { category: "Personnel", item: "Research assistants", quantity: 4, unit_cost: 900000 }, { category: "Supplies and equipment", item: "Eye drops and vision charts", quantity: 1, unit_cost: 1450000 },
    { category: "Transport", item: "Visits to schools", quantity: 24, unit_cost: 60000 }, { category: "Ethics and administration", item: "Ethics review fee", quantity: 1, unit_cost: 300000 },
  ] },
  work_plan: { activities: [
    { activity: "Ethical approval", start: "2025-12", end: "2026-01" }, { activity: "Training and pretesting", start: "2026-01", end: "2026-02" }, { activity: "Data collection", start: "2026-02", end: "2026-07" },
    { activity: "Data analysis", start: "2026-07", end: "2026-09" }, { activity: "Report writing", start: "2026-08", end: "2026-11" },
  ] },
  objectives: DEMO_OBJECTIVES,
  variables: DEMO_VARIABLES,
};
