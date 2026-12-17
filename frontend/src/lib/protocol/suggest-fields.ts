/** The protocol fields AI can draft, and what to ask for each. Shared by the server action and the client buttons. */

export type SuggestKind = "text" | "list" | "objectives" | "variables";

export type SuggestedVariable = {
  name: string;
  type: "continuous" | "categorical" | "binary" | "ordinal" | "date" | "text";
  role: "exposure" | "outcome" | "covariate" | "identifier" | "other";
  unit: string;
};

export type SuggestResult =
  | { error: string; kind?: undefined }
  | { error?: undefined; kind: "text"; options: string[] }
  | { error?: undefined; kind: "list"; items: string[] }
  | { error?: undefined; kind: "objectives"; general: string; specific: string[] }
  | { error?: undefined; kind: "variables"; items: SuggestedVariable[] };

type Spec = { kind: SuggestKind; label: string; instruction: string };

export const SUGGEST_FIELDS = {
  short_title: {
    kind: "text",
    label: "Short title",
    instruction: "Give 3 short titles (at most 8 words each) suitable for a running header. No acronyms that are not already in the title.",
  },
  research_question: {
    kind: "text",
    label: "Research question",
    instruction:
      "Give 2 or 3 alternative research questions, each a single question ending with a question mark that names the population, the setting and the outcome (and the exposure or comparison for analytical designs).",
  },
  objectives: {
    kind: "objectives",
    label: "Objectives",
    instruction:
      "Draft one general objective and 2 to 4 specific objectives. For a randomised or experimental design, treat them as primary and secondary objectives instead.",
  },
  target_population: {
    kind: "text",
    label: "Target population",
    instruction: "Give 2 or 3 alternative one-sentence definitions of the target (study) population.",
  },
  inclusion_criteria: {
    kind: "list",
    label: "Inclusion criteria",
    instruction: "List 3 to 6 inclusion criteria, each one short, objective and checkable at recruitment. Include consent or assent where relevant.",
  },
  exclusion_criteria: {
    kind: "list",
    label: "Exclusion criteria",
    instruction:
      "List 3 to 6 exclusion criteria, each one short and checkable, that remove people in whom the outcome cannot be measured reliably or who could be harmed. Do not just negate the inclusion criteria.",
  },
  variables: {
    kind: "variables",
    label: "Variables",
    instruction:
      "List the variables needed to answer every objective: the outcome(s), the exposures and the covariates or confounders, plus a participant ID. Skip variables already listed.",
  },
  statistical_methods: {
    kind: "text",
    label: "Statistical methods",
    instruction:
      "Give 2 alternative paragraphs (4 to 7 sentences) describing data cleaning, descriptive statistics, the tests or models used for each objective, how confounding is handled, and the significance level.",
  },
  primary_analysis: {
    kind: "text",
    label: "Primary analysis",
    instruction: "Give 2 alternative descriptions (2 to 4 sentences) of the analysis that answers the general / primary objective, naming the measure of effect or frequency and its 95% confidence interval.",
  },
  data_collection_methods: {
    kind: "text",
    label: "Data collection methods",
    instruction:
      "Give 2 alternative paragraphs describing step by step how participants are recruited and how each variable is measured: tools, examinations, who collects the data and how they are trained.",
  },
  data_sources: {
    kind: "text",
    label: "Data sources",
    instruction: "Give 2 alternative short descriptions of where the data come from (participants, examinations, records, registers).",
  },
  data_management_plan: {
    kind: "text",
    label: "Data management plan",
    instruction: "Give 2 alternative paragraphs covering data entry and checks, storage, access control, backup, retention period and disposal.",
  },
  consent_process: {
    kind: "text",
    label: "Consent process",
    instruction:
      "Give 2 alternative paragraphs describing who obtains written informed consent, in which languages, how capacity is handled, and that participation is voluntary with the right to withdraw without affecting care.",
  },
  risks_and_benefits: {
    kind: "text",
    label: "Risks and benefits",
    instruction: "Give 2 alternative paragraphs naming the specific risks of the procedures in this study, how each is minimised, and the direct and societal benefits.",
  },
  confidentiality_plan: {
    kind: "text",
    label: "Confidentiality plan",
    instruction: "Give 2 alternative paragraphs on coding participants, keeping identifiers separate, who can access data, and how results are reported without identifying anyone.",
  },
} as const satisfies Record<string, Spec>;

export type SuggestField = keyof typeof SUGGEST_FIELDS;
