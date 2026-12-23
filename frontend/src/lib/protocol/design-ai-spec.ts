import { DESIGN_FIELDS, designFamily, fieldsForDesign, type DesignFamily, type DesignField } from "./design-details";

// What the AI does on each design-specific methods field (lib/protocol/design-details.ts), and the reporting guideline the
// "Check this section" review uses. Shared by the server actions (lib/protocol/design-ai.ts) and the Design details section.

/** The reporting guideline a protocol of each design family is checked against. Null: nothing to check (no design fields). */
export const REPORTING_GUIDELINE: Record<DesignFamily, string | null> = {
  cross_sectional: "STROBE",
  cohort: "STROBE",
  case_control: "STROBE",
  trial: "SPIRIT",
  diagnostic: "STARD",
  systematic_review: "PRISMA-P",
  narrative_review: null,
  qualitative: "SRQR",
  mixed_methods: "STROBE and SRQR",
  case_report: "CARE",
  general: "STROBE",
};

export function guidelineFor(studyDesign: string | null | undefined): string | null {
  const f = designFamily(studyDesign);
  return f ? REPORTING_GUIDELINE[f] : null;
}

/**
 * Case report fields hold facts about a real patient. The AI only tidies what the author wrote there and never drafts them from
 * nothing, so it cannot invent a finding, a date or a treatment. (Consent for publication describes a process, so it is drafted.)
 */
export const TIDY_ONLY_FIELDS: ReadonlySet<string> = new Set([
  "case_reason", "patient_information", "clinical_findings", "case_timeline", "diagnostic_assessment", "therapeutic_intervention",
  "follow_up_outcomes", "patient_perspective",
]);

export type DesignAiMode = "draft" | "pick" | "tidy" | "search";

export function designAiMode(field: DesignField): DesignAiMode {
  if (TIDY_ONLY_FIELDS.has(field.key)) return "tidy";
  if (field.key === "search_strategy") return "search";
  if (field.options) return "pick";
  return "draft";
}

/** The button's words for each mode. */
export const DESIGN_AI_LABEL: Record<DesignAiMode, { label: string; busy: string }> = {
  draft: { label: "Suggest", busy: "Suggesting..." },
  pick: { label: "Suggest", busy: "Suggesting..." },
  search: { label: "Draft a search", busy: "Drafting..." },
  tidy: { label: "Tidy my text", busy: "Tidying..." },
};

export function optionList(field: DesignField): string[] {
  return (field.options ?? []).flatMap((g) => g.options);
}

export type DesignTask = { mode: DesignAiMode; task: string } | { error: string };

/** The instruction for one field, or why the AI can't help there yet. `current` is what the field holds now. */
export function designFieldTask(key: string, current: string): DesignTask {
  const field = DESIGN_FIELDS[key];
  if (!field) return { error: "Unknown field." };
  const mode = designAiMode(field);
  const covers = field.hint ? ` What it covers: ${field.hint}` : "";
  const has = current.trim().length > 0;
  switch (mode) {
    case "tidy":
      if (!has) {
        return { error: "Write your own notes here first. For a case report, AI only tidies what you write, so nothing about the patient is made up." };
      }
      return {
        mode,
        task:
          `Field: ${field.label}.${covers}\nThe author's own text for this field is given below as "Current text". Give 2 tidied versions of it in clear, formal ` +
          "case report prose. Use ONLY the facts in the current text: do not add, infer or change any finding, date, dose, test, " +
          "diagnosis or outcome, and do not add patient identifiers. Where a fact the CARE guideline expects is missing, leave a " +
          "placeholder in square brackets, such as [duration of symptoms], instead of filling it in.",
      };
    case "search":
      return {
        mode,
        task:
          "Field: Search strategy. Draft 2 alternative PubMed search strings for this review, built from the review question and " +
          "the eligibility criteria: one block per concept joined with AND, synonyms within a block joined with OR, MeSH terms " +
          "([Mesh]) with free-text title and abstract terms ([tiab]) and truncation where useful. After each search string, on a " +
          "new line, add one sentence naming the concepts it covers and any date or language limits. Never state a number of hits.",
      };
    case "pick":
      return {
        mode,
        task:
          `Field: ${field.label}.${covers}\nChoose the option that best fits this study's design, objectives, population and ` +
          `setting from this list: ${optionList(field).join("; ")}. Only if none fits, name a better one. Give the reason in one ` +
          "sentence that refers to this study.",
      };
    case "draft":
      return {
        mode,
        task:
          `Field to draft: ${field.label}.${covers}\nGive 2 or 3 alternative, ready-to-use texts for this field (2 to 6 sentences ` +
          "each), specific to this study's design, objectives, population, sites, variables and sample size." +
          (has ? " The field already has text (\"Current text\" below): build on it and keep every fact it states." : ""),
      };
  }
}

/** The design fields of the current design, as "key: label" lines for the section check, so findings can name their field. */
export function designFieldList(studyDesign: string | null | undefined): string[] {
  return fieldsForDesign(studyDesign).map((f) => `${f.key}: ${f.label}`);
}
