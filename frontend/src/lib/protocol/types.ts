export type ProtocolStatus = "draft" | "registered" | "superseded";

export type RegistrationMethod = "self" | "supervisor_approved";

export type VariableType =
  | "continuous"
  | "categorical"
  | "binary"
  | "ordinal"
  | "date"
  | "text";

export type VariableRole = "exposure" | "outcome" | "covariate" | "identifier" | "other";

export type ObjectiveType = "primary" | "secondary";

export type ProtocolVersionRow = {
  id: string;
  study_id: string;
  version_number: number;
  status: ProtocolStatus;
  registration_method: RegistrationMethod | null;
  registered_at: string | null;
  registered_by: string | null;
  approval_requested_at: string | null;
  /** The REC approval mark (reorganisation plan, PR 15): the approval date, optional reference number and letter. */
  rec_approved_on?: string | null;
  rec_reference?: string | null;
  rec_letter_path?: string | null;
  rec_marked_at?: string | null;
  approved_by: string | null;

  study_title: string | null;
  short_title: string | null;
  study_design: string | null;
  site: string | null;
  principal_investigator_name: string | null;
  anticipated_start_date: string | null;
  anticipated_end_date: string | null;

  research_question: string | null;

  /** Background, problem statement and justification parts (lib/protocol/background.ts). Absent before the migration. */
  background?: unknown;
  scope?: string | null;
  /** Planned analyses, each tied to an objective (lib/protocol/objective-links.ts). Absent before the migration. */
  analysis_plan?: unknown;
  /** Study sites, each with its country, city and planned sample size (lib/protocol/sites.ts). Absent before the migration. */
  sites?: unknown;
  /** One sample size calculation per objective (lib/protocol/objective-sample-size.ts). Absent before the migration. */
  objective_sample_sizes?: unknown;
  /** The Writing document that holds chapter two, the literature review (20270114090000). */
  literature_review_id?: string | null;
  /** The conceptual framework: boxes, arrows and group titles (lib/protocol/framework.ts, 20270115090000). */
  conceptual_framework?: unknown;
  /** The Writing document that holds the full protocol (20270116090000). */
  protocol_document_id?: string | null;
  /** Title page details, declaration, abstract, abbreviations and operational definitions (lib/protocol/front-matter.ts, 20270316090000). */
  front_matter?: unknown;
  /** Chapter three's study limitations and dissemination of results (20270316090000). */
  study_limitations?: string | null;
  dissemination_plan?: string | null;
  /** The budget appendix (lib/protocol/budget.ts) and the work plan and timeline (lib/protocol/work-plan.ts), 20270316090000. */
  budget?: unknown;
  work_plan?: unknown;
  /** Further appendices of the researcher's own, such as grading scales: [{ title, text }] (20270316090000). */
  extra_appendices?: unknown;

  target_population: string | null;
  setting: string | null;
  inclusion_criteria: string[];
  exclusion_criteria: string[];

  statistical_methods: string | null;
  primary_analysis: string | null;
  significance_level: number | null;
  analysis_software: string | null;

  sample_size_method: string | null;
  sample_size_inputs: Record<string, unknown> | null;
  calculated_sample_size: number | null;
  stress_test_results: unknown | null;

  data_collection_methods: string | null;
  data_sources: string | null;
  data_management_plan: string | null;

  ethical_approval_body: string | null;
  consent_process: string | null;
  risks_and_benefits: string | null;
  confidentiality_plan: string | null;

  /** Design-specific answers, { field key: text } (lib/protocol/design-details.ts). */
  design_details: Record<string, string> | null;
};

export type ObjectiveRow = {
  id: string;
  objective_type: ObjectiveType;
  description: string;
  display_order: number;
  /** Stable id that links point to; absent before the research questions migration. */
  ref?: string | null;
  /** The research question for a specific objective. */
  research_question?: string | null;
};

export type VariableRow = {
  id: string;
  variable_name: string;
  variable_slug: string;
  variable_type: VariableType;
  role: VariableRole;
  unit: string | null;
  value_labels: Record<string, string> | null;
  measurement_timepoint: string | null;
  description: string | null;
  display_order: number;
  /** Refs of the objectives this variable serves. */
  objective_refs?: string[] | null;
  /** Its group, such as "Host factors": the conceptual framework draws one box per group. Absent before the migration. */
  variable_group?: string | null;
};

export const VARIABLE_TYPES: VariableType[] = [
  "continuous",
  "categorical",
  "binary",
  "ordinal",
  "date",
  "text",
];

export const VARIABLE_ROLES: VariableRole[] = [
  "exposure",
  "outcome",
  "covariate",
  "identifier",
  "other",
];
