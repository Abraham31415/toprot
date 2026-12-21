import type { OptionGroup } from "./options";

// Design-specific protocol fields. The common sections (identity, objectives, population, variables, statistics, sample size,
// data collection, ethics) apply to every study; these add what a particular design needs, such as randomisation for a trial or the
// reference standard for a diagnostic accuracy study. Answers are stored together in protocol_versions.design_details as
// { field key: text }. A field belongs to one or more design families; when the design changes, answers for fields the new design
// does not use are kept (and listed), never deleted. Each field also has a topic: the unit placed in a manuscript as a linked
// protocol block (lib/writing/protocol-blocks.ts).

export type DesignFamily =
  | "cross_sectional" | "cohort" | "case_control" | "trial" | "diagnostic"
  | "systematic_review" | "narrative_review" | "qualitative" | "mixed_methods" | "case_report" | "general";

export const FAMILY_LABEL: Record<DesignFamily, string> = {
  cross_sectional: "cross-sectional and descriptive studies",
  cohort: "cohort and longitudinal studies",
  case_control: "case-control studies",
  trial: "trials and other intervention studies",
  diagnostic: "diagnostic accuracy and screening studies",
  systematic_review: "systematic and scoping reviews",
  narrative_review: "narrative reviews",
  qualitative: "qualitative studies",
  mixed_methods: "mixed-methods studies",
  case_report: "case reports",
  general: "this design",
};

/** The design family of a free-text study design. Order matters: the more specific patterns are tried first. */
export function designFamily(studyDesign: string | null | undefined): DesignFamily | null {
  const d = (studyDesign ?? "").toLowerCase();
  if (!d.trim()) return null;
  if (/narrative review|literature review/.test(d)) return "narrative_review";
  if (/systematic review|meta-?analys|scoping review|umbrella review|rapid review/.test(d)) return "systematic_review";
  if (/case report|single case/.test(d)) return "case_report";
  if (/mixed[- ]methods?/.test(d)) return "mixed_methods";
  if (/qualitative|phenomenolog|grounded theory|ethnograph|narrative inquiry|focus group|in-depth interview/.test(d)) return "qualitative";
  if (/diagnostic|accuracy|screening|method comparison|agreement/.test(d)) return "diagnostic";
  if (/random|\brct\b|trial|quasi|before-and-after|pre-?post|interrupted time series|experimental/.test(d)) return "trial";
  if (/case[- ]control|case-crossover/.test(d)) return "case_control";
  if (/cohort|longitudinal|panel|prognostic|prediction model|follow-up study/.test(d)) return "cohort";
  if (/cross[- ]sectional|prevalence|survey|descriptive|case series|audit|service evaluation|ecological/.test(d)) return "cross_sectional";
  return "general";
}

export type DesignTopic =
  | "sampling" | "outcome_definition" | "quality_control" | "exposure_followup" | "cases_controls"
  | "intervention" | "randomisation" | "blinding" | "monitoring" | "registration" | "test_methods"
  | "review_question" | "review_sources" | "review_search" | "review_selection" | "review_bias" | "review_synthesis"
  | "qualitative_approach" | "qualitative_collection" | "qualitative_analysis"
  | "case_reason" | "case_patient" | "case_findings" | "case_timeline" | "case_diagnosis" | "case_intervention" | "case_outcomes"
  | "case_perspective" | "case_consent";

/** The heading each topic is placed under when inserted on its own, in the order topics are shown. */
export const DESIGN_TOPICS: { id: DesignTopic; label: string }[] = [
  { id: "sampling", label: "Sampling and recruitment" },
  { id: "cases_controls", label: "Cases and controls" },
  { id: "exposure_followup", label: "Exposure and follow-up" },
  { id: "outcome_definition", label: "Outcome definition" },
  { id: "intervention", label: "Intervention and comparator" },
  { id: "randomisation", label: "Randomisation" },
  { id: "blinding", label: "Blinding" },
  { id: "monitoring", label: "Safety monitoring" },
  { id: "registration", label: "Registration" },
  { id: "test_methods", label: "Index test and reference standard" },
  { id: "review_question", label: "Review question" },
  { id: "review_sources", label: "Information sources" },
  { id: "review_search", label: "Search strategy" },
  { id: "review_selection", label: "Selection and data extraction" },
  { id: "review_bias", label: "Risk of bias assessment" },
  { id: "review_synthesis", label: "Synthesis methods" },
  { id: "qualitative_approach", label: "Qualitative approach" },
  { id: "qualitative_collection", label: "Interviews and discussions" },
  { id: "qualitative_analysis", label: "Qualitative analysis" },
  { id: "quality_control", label: "Quality control" },
  { id: "case_reason", label: "Why this case is reported" },
  { id: "case_patient", label: "Patient information" },
  { id: "case_findings", label: "Clinical findings" },
  { id: "case_timeline", label: "Timeline" },
  { id: "case_diagnosis", label: "Diagnostic assessment" },
  { id: "case_intervention", label: "Therapeutic intervention" },
  { id: "case_outcomes", label: "Follow-up and outcomes" },
  { id: "case_perspective", label: "Patient perspective" },
  { id: "case_consent", label: "Consent for publication" },
];

export type DesignField = {
  key: string;
  label: string;
  topic: DesignTopic;
  hint?: string;
  placeholder?: string;
  /** Searchable suggestions for a short answer; free text is still accepted. Without options the field is a text area. */
  options?: readonly OptionGroup[];
  /** Counted in the section's completion. */
  required?: boolean;
};

const SAMPLING_OPTIONS: readonly OptionGroup[] = [
  { group: "Probability sampling", options: ["Simple random sampling", "Systematic random sampling", "Stratified random sampling", "Cluster sampling", "Multistage sampling"] },
  { group: "Non-probability sampling", options: ["Consecutive sampling", "Convenience sampling", "Purposive sampling", "Snowball sampling", "Quota sampling", "Total population sampling"] },
];
const ALLOCATION_OPTIONS: readonly OptionGroup[] = [{ group: "Common ratios", options: ["1:1", "2:1", "1:1:1", "3:1"] }];
const QUAL_APPROACH_OPTIONS: readonly OptionGroup[] = [
  { group: "Approaches", options: ["Qualitative descriptive", "Phenomenology", "Grounded theory", "Ethnography", "Qualitative case study", "Narrative inquiry"] },
];
const ROB_OPTIONS: readonly OptionGroup[] = [
  { group: "Common tools", options: ["Cochrane RoB 2 (randomised trials)", "ROBINS-I (non-randomised studies)", "Newcastle-Ottawa Scale", "JBI critical appraisal checklists", "QUADAS-2 (diagnostic accuracy)", "CASP checklists"] },
];

export const DESIGN_FIELDS: Record<string, DesignField> = Object.fromEntries(([
  // Shared by several observational designs
  { key: "sampling_technique", label: "Sampling technique", topic: "sampling", options: SAMPLING_OPTIONS, placeholder: "Search or type, e.g. consecutive sampling", required: true },
  { key: "recruitment_procedure", label: "Recruitment procedure", topic: "sampling", hint: "How participants are identified, approached and enrolled, and by whom." },
  { key: "outcome_definition", label: "Outcome definition", topic: "outcome_definition", hint: "How the main outcome is defined and diagnosed. For a prevalence study, the case definition and the examination that confirms it.", required: true },
  { key: "tools_and_training", label: "Tools, pretesting and training", topic: "quality_control", hint: "How data collection tools are developed or adapted and pretested, and how data collectors are trained and supervised." },
  // Cohort
  { key: "exposure_definition", label: "Exposure definition and measurement", topic: "exposure_followup", hint: "What counts as exposed, how and when exposure is measured.", required: true },
  { key: "follow_up_schedule", label: "Follow-up schedule", topic: "exposure_followup", hint: "Length of follow-up and the timing of each visit or contact.", required: true },
  { key: "loss_to_follow_up", label: "Handling loss to follow-up", topic: "exposure_followup", hint: "How participants are retained and traced, and how losses are handled in the analysis." },
  // Case-control
  { key: "case_definition", label: "Case definition", topic: "cases_controls", required: true },
  { key: "case_source", label: "Source of cases", topic: "cases_controls", hint: "Where and how cases are identified." },
  { key: "control_source", label: "Source and selection of controls", topic: "cases_controls", required: true },
  { key: "matching", label: "Matching", topic: "cases_controls", hint: "Matching variables and the ratio of controls to cases, or that controls are unmatched." },
  { key: "exposure_measurement", label: "Exposure measurement", topic: "cases_controls", hint: "How past exposure is measured, the same way for cases and controls." },
  { key: "assessor_blinding", label: "Blinding of assessors", topic: "cases_controls", hint: "Whether those measuring exposure know who is a case." },
  // Trials and other intervention studies
  { key: "intervention", label: "Intervention", topic: "intervention", hint: "Enough detail to repeat it: what, by whom, how often, for how long.", required: true },
  { key: "comparator", label: "Comparator", topic: "intervention", hint: "Placebo, usual care or an active control, described in the same detail.", required: true },
  { key: "allocation_ratio", label: "Allocation ratio", topic: "randomisation", options: ALLOCATION_OPTIONS, placeholder: "e.g. 1:1" },
  { key: "sequence_generation", label: "Sequence generation", topic: "randomisation", hint: "How the random allocation sequence is generated, including any blocking or stratification." },
  { key: "allocation_concealment", label: "Allocation concealment", topic: "randomisation", hint: "How the sequence is concealed until assignment, and who enrols and assigns participants." },
  { key: "blinding", label: "Blinding", topic: "blinding", hint: "Who is blinded (participants, care providers, outcome assessors, analysts) and how." },
  { key: "adverse_events", label: "Adverse events", topic: "monitoring", hint: "How harms are collected, graded and reported." },
  { key: "stopping_rules", label: "Stopping rules and interim analyses", topic: "monitoring" },
  { key: "data_monitoring", label: "Data and safety monitoring", topic: "monitoring", hint: "Whether there is a data monitoring committee, its membership and role." },
  { key: "registration", label: "Registration", topic: "registration", hint: "Registry and number, for example the Pan African Clinical Trials Registry for a trial or PROSPERO for a review." },
  // Diagnostic accuracy
  { key: "index_test", label: "Index test", topic: "test_methods", hint: "The test being evaluated, how it is done and by whom.", required: true },
  { key: "reference_standard", label: "Reference standard", topic: "test_methods", hint: "The best available method for confirming the condition.", required: true },
  { key: "positivity_cutoffs", label: "Positivity cut-offs", topic: "test_methods", hint: "What counts as a positive result for each test, and whether cut-offs were set in advance." },
  { key: "test_reader_blinding", label: "Blinding of test readers", topic: "test_methods", hint: "Whether those reading each test know the other test's result." },
  { key: "test_interval", label: "Order and interval between tests", topic: "test_methods" },
  // Reviews
  { key: "review_question", label: "Review question (PICO)", topic: "review_question", hint: "Population, intervention or exposure, comparator and outcomes, or the equivalent for your question.", required: true },
  { key: "databases", label: "Databases and other sources", topic: "review_sources", hint: "For example PubMed, Embase, Cochrane Library, African Journals Online, grey literature, with date limits.", required: true },
  { key: "search_strategy", label: "Search strategy", topic: "review_search", hint: "The search terms and how they are combined, for at least one database." },
  { key: "screening_process", label: "Screening process", topic: "review_selection", hint: "How titles, abstracts and full texts are screened, by how many reviewers, and how disagreements are resolved." },
  { key: "data_extraction", label: "Data extraction", topic: "review_selection" },
  { key: "risk_of_bias_tool", label: "Risk of bias tool", topic: "review_bias", options: ROB_OPTIONS, placeholder: "Search or type the tool" },
  { key: "synthesis_method", label: "Synthesis method", topic: "review_synthesis", hint: "Meta-analysis model and heterogeneity measures, or how results are synthesised narratively." },
  // Qualitative
  { key: "qualitative_approach", label: "Qualitative approach", topic: "qualitative_approach", options: QUAL_APPROACH_OPTIONS, placeholder: "Search or type, e.g. phenomenology", required: true },
  { key: "reflexivity", label: "Researcher position and reflexivity", topic: "qualitative_approach", hint: "Who collects the data, their relationship to participants, and how their influence is considered." },
  { key: "sample_size_rationale", label: "Number of participants", topic: "sampling", hint: "How the number of interviews or groups is decided, for example data saturation." },
  { key: "interview_guide", label: "Interviews, discussions and guides", topic: "qualitative_collection", hint: "In-depth interviews, focus group discussions or key informant interviews; the guide, language, recording and transcription.", required: true },
  { key: "qualitative_analysis", label: "Analysis method", topic: "qualitative_analysis", hint: "For example thematic analysis: how data are coded, by whom, and with what software.", required: true },
  { key: "trustworthiness", label: "Trustworthiness", topic: "qualitative_analysis", hint: "Credibility, dependability, confirmability and transferability, for example member checking or an audit trail." },
  // Case report, following the CARE checklist
  { key: "case_reason", label: "Why this case is worth reporting", topic: "case_reason", hint: "What is new or unusual, and what others can learn from it.", required: true },
  { key: "patient_information", label: "Patient information", topic: "case_patient", hint: "De-identified age, sex and other relevant details; main concerns and symptoms; relevant medical, family and psychosocial history.", required: true },
  { key: "clinical_findings", label: "Clinical findings", topic: "case_findings", hint: "The relevant examination findings.", required: true },
  { key: "case_timeline", label: "Timeline", topic: "case_timeline", hint: "Key dates of presentation, investigations, treatment and follow-up." },
  { key: "diagnostic_assessment", label: "Diagnostic assessment", topic: "case_diagnosis", hint: "Investigations, diagnostic challenges, the differential diagnosis and the final diagnosis.", required: true },
  { key: "therapeutic_intervention", label: "Therapeutic intervention", topic: "case_intervention", hint: "Treatment given (dose, route, duration) and any changes, with the reasons." },
  { key: "follow_up_outcomes", label: "Follow-up and outcomes", topic: "case_outcomes", hint: "Clinician- and patient-assessed outcomes, adherence, and any adverse or unexpected events." },
  { key: "patient_perspective", label: "Patient perspective", topic: "case_perspective", hint: "The patient's or family's own account, where they agree to share it." },
  { key: "publication_consent", label: "Consent for publication", topic: "case_consent", hint: "How the patient's (or guardian's) written consent to publish is obtained.", required: true },
] as DesignField[]).map((f) => [f.key, f]));

const OBSERVATIONAL_SHARED = ["sampling_technique", "recruitment_procedure"];

export const FAMILY_FIELDS: Record<DesignFamily, string[]> = {
  cross_sectional: [...OBSERVATIONAL_SHARED, "outcome_definition", "tools_and_training"],
  cohort: [...OBSERVATIONAL_SHARED, "exposure_definition", "follow_up_schedule", "loss_to_follow_up", "outcome_definition", "tools_and_training"],
  case_control: ["case_definition", "case_source", "control_source", "matching", "exposure_measurement", "assessor_blinding", "tools_and_training"],
  trial: ["recruitment_procedure", "intervention", "comparator", "allocation_ratio", "sequence_generation", "allocation_concealment", "blinding", "outcome_definition", "adverse_events", "stopping_rules", "data_monitoring", "registration"],
  diagnostic: [...OBSERVATIONAL_SHARED, "index_test", "reference_standard", "positivity_cutoffs", "test_reader_blinding", "test_interval"],
  systematic_review: ["review_question", "registration", "databases", "search_strategy", "screening_process", "data_extraction", "risk_of_bias_tool", "synthesis_method"],
  // A narrative review goes straight to the manuscript and has no review protocol, so it has no design-specific fields.
  narrative_review: [],
  qualitative: ["qualitative_approach", "sampling_technique", "sample_size_rationale", "recruitment_procedure", "interview_guide", "qualitative_analysis", "trustworthiness", "reflexivity"],
  mixed_methods: [...OBSERVATIONAL_SHARED, "outcome_definition", "tools_and_training", "qualitative_approach", "sample_size_rationale", "interview_guide", "qualitative_analysis", "trustworthiness"],
  case_report: ["case_reason", "patient_information", "clinical_findings", "case_timeline", "diagnostic_assessment", "therapeutic_intervention", "follow_up_outcomes", "patient_perspective", "publication_consent"],
  general: [...OBSERVATIONAL_SHARED, "tools_and_training"],
};

export type DesignDetails = Record<string, string>;

/** The fields shown for a study design, in order. Empty until a design is chosen. */
export function fieldsForDesign(studyDesign: string | null | undefined): DesignField[] {
  const fam = designFamily(studyDesign);
  return fam ? FAMILY_FIELDS[fam].map((k) => DESIGN_FIELDS[k]) : [];
}

const MAX_ANSWER = 20000;

/** Stored answers as a clean object of known keys to non-empty strings. Anything else (unknown keys, non-strings) is dropped. */
export function cleanDesignDetails(raw: unknown): DesignDetails {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: DesignDetails = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (DESIGN_FIELDS[k] && typeof v === "string" && v.trim()) out[k] = v.slice(0, MAX_ANSWER);
  }
  return out;
}

/** Answers kept from another design that the current design does not show. */
export function hiddenAnswers(studyDesign: string | null | undefined, details: DesignDetails): DesignField[] {
  const shown = new Set(fieldsForDesign(studyDesign).map((f) => f.key));
  return Object.keys(cleanDesignDetails(details)).filter((k) => !shown.has(k)).map((k) => DESIGN_FIELDS[k]);
}

/** The answered fields of one topic for the current design, in display order. */
export function topicAnswers(topic: DesignTopic, studyDesign: string | null | undefined, details: DesignDetails | null | undefined): { field: DesignField; value: string }[] {
  const d = cleanDesignDetails(details);
  return fieldsForDesign(studyDesign).filter((f) => f.topic === topic && d[f.key]).map((f) => ({ field: f, value: d[f.key] }));
}

/** Designs where a calculated sample size and a significance level are not usually part of the protocol. */
export const NO_SAMPLE_SIZE_CALC = new Set<DesignFamily>(["qualitative", "case_report", "systematic_review", "narrative_review"]);
export const needsSampleSizeCalculation = (studyDesign: string | null | undefined) => {
  const f = designFamily(studyDesign);
  return !f || !NO_SAMPLE_SIZE_CALC.has(f);
};

/** The design answers as prompt lines for the AI review and suggestions: only the fields the current design shows. */
export function designDetailLines(studyDesign: string | null | undefined, details: DesignDetails | null | undefined): string[] {
  const d = cleanDesignDetails(details);
  const fields = fieldsForDesign(studyDesign);
  if (!fields.length) return [];
  return ["Design details:", ...fields.map((f) => `  - ${f.label}: ${d[f.key]?.replace(/\s+/g, " ").trim() || "(not written yet)"}`)];
}
