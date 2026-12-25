import type { TemplateId } from "./templates";
import { buildBlockContent, blockLabel, type ProtocolBlockId, type ProtocolSnapshot } from "./protocol-blocks";

// Which protocol blocks go under which template heading when a manuscript starts "with text from my protocol".
// Only headings listed here are filled, each block is used at most once per document, and a heading is filled at its first
// occurrence only (STROBE and STARD have "Participants" under both Methods and Results; the protocol belongs under Methods).
// A block the protocol has nothing for is skipped, so its heading stays empty: no placeholder text is ever inserted.

// The design-specific blocks (randomisation, index test and so on) sit under the design heading of templates that have no heading of
// their own for them. Only blocks the study's design uses and the protocol has answered are placed, so a list here is a ceiling.
const DESIGN_SPECIFIC: ProtocolBlockId[] = ["qualitative_approach", "intervention", "randomisation", "blinding", "test_methods", "exposure_followup", "registration"];
const REVIEW_METHODS: ProtocolBlockId[] = ["review_sources", "review_search", "review_selection", "review_bias"];

// The design statement ("study_design") and the site, setting and study period ("setting") are separate blocks, so a template with
// its own "Setting" heading gets the setting there. Every protocol block a design can fill is placed somewhere in its usual templates;
// __tests__/protocol-coverage.test.ts checks this and lists the deliberate exceptions.
export const HEADING_BLOCKS: Partial<Record<TemplateId, Record<string, ProtocolBlockId[]>>> = {
  protocol: {
    "Declaration": ["declaration"],
    "Approval": ["approval"],
    "List of abbreviations": ["abbreviations"],
    "Operational definitions": ["operational_definitions"],
    "Abstract": ["abstract"],
    "Background": ["background_section"],
    "Problem statement": ["problem_statement"],
    "Justification": ["justification"],
    "Research questions": ["research_question", "review_question"],
    "Objectives": ["objectives"],
    "Conceptual framework": ["conceptual_framework"],
    "Scope of the study": ["scope"],
    "Study design": ["study_design", ...DESIGN_SPECIFIC],
    "Study setting": ["site_setting"],
    "Study period": ["study_period"],
    "Study population and eligibility": ["population", "cases_controls"],
    "Sample size": ["sample_size"],
    "Sampling procedure": ["sampling", "site_allocation"],
    "Study variables": ["variables", "outcome_definition"],
    "Data collection": ["data_collection", "qualitative_collection", ...REVIEW_METHODS, "case_timeline"],
    "Quality control": ["quality_control"],
    "Data management and analysis": ["analysis", "qualitative_analysis", "review_synthesis"],
    "Ethical considerations": ["ethics", "monitoring", "case_consent"],
    "Study limitations": ["limitations"],
    "Dissemination of results": ["dissemination"],
    "Appendix 1: Consent form": ["consent_form"],
    "Appendix 2: Questionnaires": ["questionnaires"],
    "Appendix 3: Study budget": ["budget"],
    "Appendix 4: Work plan and timeline": ["work_plan"],
    "Appendix 5: Data management plan": ["data_management_plan"],
    "Appendix 6: Analysis plan": ["analysis_plan"],
  },
  research_proposal: {
    "Conceptual framework": ["conceptual_framework"],
    "Research question": ["research_question", "review_question"],
    "Objectives": ["objectives"],
    "Study design": ["study_design", ...DESIGN_SPECIFIC],
    "Setting and population": ["setting"],
    "Eligibility criteria": ["population", "cases_controls"],
    "Sample size and sampling": ["sample_size", "sampling"],
    "Study variables and operational definitions": ["variables", "outcome_definition"],
    "Data collection": ["data_collection", "qualitative_collection", ...REVIEW_METHODS, "case_timeline"],
    "Quality control": ["quality_control"],
    "Data management and analysis": ["analysis", "qualitative_analysis", "review_synthesis"],
    "Ethical considerations": ["ethics", "monitoring", "case_consent"],
    "Limitations": ["limitations"],
    "Work plan and timeline": ["work_plan"],
    "Budget": ["budget"],
    "Dissemination plan": ["dissemination"],
  },
  // Also used for mixed-methods studies, so the qualitative parts have a place here too.
  original_article: {
    "Aim and objectives": ["research_question", "objectives"],
    "Study design and setting": ["study_design", "setting", ...DESIGN_SPECIFIC],
    "Participants": ["population", "sampling", "cases_controls"],
    "Variables and measurement": ["variables", "outcome_definition", "data_collection", "qualitative_collection", "quality_control"],
    "Sample size": ["sample_size"],
    "Statistical analysis": ["analysis", "qualitative_analysis"],
    "Ethical considerations": ["ethics", "monitoring"],
  },
  observational_article: {
    "Objectives": ["research_question", "objectives"],
    "Study design": ["study_design"],
    "Setting": ["setting"],
    "Participants": ["population", "sampling", "cases_controls", "exposure_followup"],
    "Variables": ["variables", "outcome_definition"],
    "Data sources and measurement": ["data_collection", "quality_control"],
    "Study size": ["sample_size"],
    "Statistical methods": ["analysis"],
    "Ethics approval and consent": ["ethics"],
  },
  trial_article: {
    "Trial registration": ["registration"],
    "Objectives": ["research_question", "objectives"],
    "Trial design": ["study_design"],
    "Trial setting": ["setting"],
    "Eligibility criteria": ["population", "sampling"],
    "Intervention and comparator": ["intervention"],
    "Outcomes": ["variables", "outcome_definition", "data_collection"],
    "Harms": ["monitoring"],
    "Sample size": ["sample_size"],
    "Randomisation": ["randomisation"],
    "Blinding": ["blinding"],
    "Statistical methods": ["analysis"],
    "Ethics approval and consent": ["ethics"],
  },
  diagnostic_accuracy_article: {
    "Study objectives and hypotheses": ["research_question", "objectives"],
    "Study design": ["study_design"],
    // STARD asks for the setting, locations and dates under Participants.
    "Participants": ["population", "setting", "sampling"],
    "Test methods": ["test_methods", "data_collection", "variables"],
    "Analysis": ["analysis", "sample_size"],
    "Ethics approval and consent": ["ethics"],
  },
  qualitative_article: {
    "Purpose or research question": ["research_question", "objectives"],
    "Qualitative approach and research paradigm": ["study_design", "qualitative_approach"],
    "Context": ["setting"],
    "Sampling strategy": ["population", "sampling"],
    "Ethical issues pertaining to human subjects": ["ethics"],
    "Data collection methods": ["qualitative_collection", "data_collection"],
    "Data analysis": ["qualitative_analysis", "analysis"],
  },
  systematic_review: {
    "Objectives": ["research_question", "objectives", "review_question"],
    // PRISMA has no design item; the design statement ("a systematic review and meta-analysis") opens the Methods.
    "Methods": ["study_design"],
    "Protocol and registration": ["registration"],
    "Eligibility criteria": ["population"],
    "Information sources": ["review_sources"],
    "Search strategy": ["review_search"],
    "Selection process": ["review_selection"],
    "Risk of bias assessment": ["review_bias"],
    "Synthesis methods": ["analysis", "review_synthesis"],
    "Other information": ["ethics"],
  },
  case_report: {
    "Introduction": ["case_reason"],
    "Patient information": ["case_patient"],
    "Clinical findings": ["case_findings"],
    "Timeline": ["case_timeline"],
    "Diagnostic assessment": ["case_diagnosis"],
    "Therapeutic intervention": ["case_intervention"],
    "Follow-up and outcomes": ["case_outcomes"],
    "Patient perspective": ["case_perspective"],
    "Informed consent": ["case_consent", "ethics"],
  },
  thesis: {
    "Conceptual framework": ["conceptual_framework"],
    "Objectives": ["research_question", "objectives", "review_question"],
    "Operational definitions": ["variables", "outcome_definition"],
    "Study design and setting": ["study_design", "setting", ...DESIGN_SPECIFIC],
    "Population and sampling": ["population", "sample_size", "sampling", "cases_controls"],
    "Data collection": ["data_collection", "qualitative_collection", ...REVIEW_METHODS],
    "Quality control": ["quality_control"],
    "Data analysis": ["analysis", "qualitative_analysis", "review_synthesis"],
    "Ethical considerations": ["ethics", "monitoring", "case_consent"],
  },
  narrative_review: {
    "Introduction": ["research_question", "objectives"],
    "Methods": ["study_design", "population", "data_collection"],
  },
  review_report: {
    "Objectives": ["research_question", "objectives", "review_question"],
    "Chapter 2: Methods": ["study_design"],
    "Protocol and registration": ["registration"],
    "Eligibility criteria": ["population"],
    "Information sources": ["review_sources"],
    "Search strategy": ["review_search"],
    "Selection process": ["review_selection"],
    "Risk of bias assessment": ["review_bias"],
    "Synthesis methods": ["analysis", "review_synthesis"],
  },
  study_report: {
    "Background": ["background_section"],
    "Objectives": ["research_question", "objectives"],
    "Data source": ["setting", "data_collection"],
    "Study population": ["population", "sample_size", "sampling"],
    "Variables": ["variables", "outcome_definition"],
    "Data analysis": ["analysis"],
    "Ethical considerations": ["ethics"],
  },
  dissertation: {
    "Research questions and hypotheses": ["research_question", "objectives", "review_question"],
    "Research design": ["study_design", "setting", ...DESIGN_SPECIFIC],
    "Study population and sampling": ["population", "sample_size", "sampling", "cases_controls"],
    "Instruments and data collection": ["variables", "outcome_definition", "data_collection", "qualitative_collection", ...REVIEW_METHODS],
    "Validity, reliability and rigour": ["quality_control"],
    "Data analysis": ["analysis", "qualitative_analysis", "review_synthesis"],
    "Ethical considerations": ["ethics", "monitoring", "case_consent"],
  },
};

/**
 * Templates that report a finished study. Protocol text is written in the future tense ("will be recruited"), so when it is
 * copied into one of these the person is told to rewrite it in the past tense and add the results.
 */
const REPORTS_RESULTS = new Set<TemplateId>([
  "original_article", "observational_article", "trial_article", "diagnostic_accuracy_article", "qualitative_article", "systematic_review", "thesis", "dissertation",
  "review_report", "study_report",
]);
export const reportsResults = (id: TemplateId) => REPORTS_RESULTS.has(id);

export const TENSE_NOTE =
  "Text placed from your protocol is copied as written, in the future tense. Rewrite it in the past tense to describe what was done, and add your results.";

/**
 * The protocol blocks for each heading of a template, in heading order, given a list of the template's section titles.
 * Returns one entry per section (an empty list where nothing is placed). With a snapshot, blocks the protocol has nothing for
 * are left out; without one, every mapped block is listed.
 */
export function blocksForSections(id: TemplateId, titles: string[], p?: ProtocolSnapshot | null): ProtocolBlockId[][] {
  const map = HEADING_BLOCKS[id] ?? {};
  const seenHeading = new Set<string>(), usedBlock = new Set<ProtocolBlockId>();
  return titles.map((title) => {
    const blocks = map[title];
    if (!blocks || seenHeading.has(title)) return [];
    seenHeading.add(title);
    const out = blocks.filter((b) => !usedBlock.has(b) && (!p || buildBlockContent(b, p).length > 0));
    out.forEach((b) => usedBlock.add(b));
    return out;
  });
}

export type FillPlanItem = { heading: string; blocks: string[] };

/** The headings that will receive protocol text, with the labels of the blocks each gets. Shown in the new-manuscript form. */
export function protocolFillPlan(id: TemplateId, titles: string[], p: ProtocolSnapshot | null | undefined): FillPlanItem[] {
  if (!p) return [];
  return blocksForSections(id, titles, p)
    .map((blocks, i) => ({ heading: titles[i], blocks: blocks.map(blockLabel) }))
    .filter((x) => x.blocks.length > 0);
}

/** Whether a document still holds any linked protocol block (one the person has not unlinked). */
export function hasProtocolBlocks(doc: { content?: { type: string; content?: unknown[] }[] } | null | undefined): boolean {
  const walk = (nodes: unknown[] | undefined): boolean =>
    (nodes ?? []).some((n) => { const x = n as { type?: string; content?: unknown[] }; return x?.type === "protocolBlock" || walk(x?.content); });
  return walk(doc?.content);
}
