import type { Doc, DocNode } from "./doc";
import { suggestChecklist } from "@/lib/checklists/data";
import { designFamily } from "@/lib/protocol/design-details";
import { protocolBlockNode, type ProtocolSnapshot } from "./protocol-blocks";
import { blocksForSections } from "./protocol-template";

// Starting structures. A template only creates headings: no sample text is inserted, so nothing
// placeholder-like can slip into a submitted manuscript. The one-line hints are shown beside the editor.
// The one exception is the person's own protocol: when they choose "Start with text from my protocol", headings that match a
// part of the protocol receive it as a linked protocol block (lib/writing/protocol-template.ts). Empty protocol fields add nothing.
// Reporting guidelines are named only where the template follows their published headings; following a
// template is not a claim of compliance, and the guidance text says to check the full checklist.

export type TemplateId =
  | "blank" | "research_proposal" | "original_article" | "observational_article" | "trial_article" | "diagnostic_accuracy_article"
  | "qualitative_article" | "systematic_review" | "case_report" | "thesis" | "dissertation" | "conference_abstract" | "literature_review" | "protocol"
  | "review_report" | "study_report" | "narrative_review";

export type Section = { title: string; level: 1 | 2 | 3; hint?: string; wordLimit?: number };
export type Template = {
  id: TemplateId;
  name: string;
  description: string;
  guideline?: string;
  /** A target for the whole document, shown as a progress guide. Not enforced. */
  wordTarget?: number;
  sections: Section[];
};

const LIT_REVIEW_HINT = "What published studies show about your question, organised by theme, ending with the gap your study fills.";
const FRAMEWORK_HINT = "A diagram and a short explanation of how the exposures, outcomes and other variables are expected to relate.";
const PAST_TENSE_HINT = "Write what was done, in the past tense. Text placed from the protocol is in the future tense.";
const AMENDMENTS_HINT = "What changed after approval and what happened differently from the protocol. Use Amendments and deviations in the Data Studio row of the toolbar to place them from the project.";
const RESULTS_HINT = "One section per specific objective. Use Results by objective in the Data Studio row of the toolbar to place each objective's linked tables and figures.";
const DEFINITIONS_HINT = "How each key term and variable is defined and measured in this study.";
// Not an item of STROBE, CONSORT or STARD, but most journals ask for the ethics statement in the Methods.
const ETHICS_SECTION: Section = { title: "Ethics approval and consent", level: 2, hint: "Approval body and reference number, and how consent was obtained." };

// Chapter two of a protocol (reorganisation plan, PR 12). Started from the protocol builder, which adds a heading per theme or per
// specific objective between the first two headings and the last, the gap in the literature (buildLiteratureReviewDoc).
const LIT_REVIEW_SECTIONS: Section[] = [
  { title: "Introduction", level: 1, hint: "What this chapter covers and how it is organised." },
  { title: "Search strategy", level: 1, hint: "Databases, search terms, years and languages searched, and how papers were chosen." },
  { title: "Gap in the literature", level: 1, hint: "What the studies under the headings above leave unanswered, especially in your setting, and how this study fills it. Keep it consistent with the gap in your protocol's Background." },
];

// The full study protocol (reorganisation plan, PR 14), filled from the protocol builder: chapter one from the builder's parts,
// chapter two from the literature review document, chapter three from the methods, and the appendices. References come before the
// appendices (lib/writing/doc.ts referencesHeadingIndex).
const FRONT_HINT = "Filled from the protocol builder's Protocol document step. Edit it there and tap Update from protocol, or write here.";
const PROTOCOL_SECTIONS: Section[] = [
  // Front matter, as a university proposal sets it out. The title page, table of contents and lists of tables and figures come from
  // the export's page layout, which building the document fills in.
  { title: "Declaration", level: 1, hint: FRONT_HINT },
  { title: "Approval", level: 1, hint: FRONT_HINT },
  { title: "List of abbreviations", level: 1, hint: FRONT_HINT },
  { title: "Operational definitions", level: 1, hint: FRONT_HINT },
  { title: "Abstract", level: 1, hint: "Background, objectives, methods and expected use of the results, usually within 300 words. Easiest written last." },
  { title: "Chapter one: Introduction", level: 1 },
  { title: "Background", level: 2 },
  { title: "Problem statement", level: 2 },
  { title: "Justification", level: 2 },
  { title: "Research questions", level: 2 },
  { title: "Objectives", level: 2 },
  { title: "Conceptual framework", level: 2, hint: FRAMEWORK_HINT },
  { title: "Scope of the study", level: 2 },
  { title: "Chapter two: Literature review", level: 1, hint: LIT_REVIEW_HINT },
  { title: "Chapter three: Methodology", level: 1 },
  { title: "Study design", level: 2 },
  { title: "Study setting", level: 2 },
  { title: "Study period", level: 2 },
  { title: "Study population and eligibility", level: 2 },
  { title: "Sample size", level: 2 },
  { title: "Sampling procedure", level: 2 },
  { title: "Study variables", level: 2 },
  { title: "Data collection", level: 2 },
  { title: "Quality control", level: 2 },
  { title: "Data management and analysis", level: 2 },
  { title: "Ethical considerations", level: 2 },
  { title: "Study limitations", level: 2 },
  { title: "Dissemination of results", level: 2 },
  { title: "References", level: 1 },
  { title: "Appendices", level: 1 },
  { title: "Appendix 1: Consent form", level: 2 },
  { title: "Appendix 2: Questionnaires", level: 2 },
  { title: "Appendix 3: Study budget", level: 2 },
  { title: "Appendix 4: Work plan and timeline", level: 2 },
  { title: "Appendix 5: Data management plan", level: 2 },
  { title: "Appendix 6: Analysis plan", level: 2 },
];

const IMRAD: Section[] = [
  { title: "Abstract", level: 1, hint: "Structured: background, methods, results, conclusions. Check the journal's word limit." },
  { title: "Introduction", level: 1, hint: "What is known, the gap, and your objective." },
  { title: "Aim and objectives", level: 2 },
  { title: "Methods", level: 1 },
  { title: "Study design and setting", level: 2, hint: "Design, site, dates." },
  { title: "Participants", level: 2, hint: "Eligibility criteria and how people were selected." },
  { title: "Variables and measurement", level: 2, hint: "Exposures, outcomes, confounders, how each was measured." },
  { title: "Sample size", level: 2, hint: "How the size was decided." },
  { title: "Statistical analysis", level: 2, hint: "Methods, software, missing data handling." },
  { title: "Ethical considerations", level: 2, hint: "Approval body, reference number, consent." },
  { title: "Results", level: 1, hint: "Report findings without interpretation." },
  { title: "Discussion", level: 1, hint: "Key findings, comparison with other work, strengths and limitations, implications." },
  { title: "Conclusion", level: 1 },
  { title: "Acknowledgements", level: 1 },
  { title: "Funding and conflicts of interest", level: 1 },
];

export const TEMPLATES: Template[] = [
  { id: "blank", name: "Blank document", description: "Start with an empty page.", sections: [] },
  {
    id: "research_proposal",
    name: "Research proposal",
    description: "Background, literature review, conceptual framework, objectives, methods, ethics, work plan, budget and appendices.",
    sections: [
      { title: "Background", level: 1, hint: "The problem, what is already known, and why it matters here." },
      { title: "Problem statement", level: 1 },
      { title: "Justification", level: 1, hint: "Who will use the findings and how." },
      { title: "Literature review", level: 1, hint: LIT_REVIEW_HINT },
      { title: "Conceptual framework", level: 1, hint: FRAMEWORK_HINT },
      { title: "Research question", level: 1 },
      { title: "Objectives", level: 1, hint: "One general objective and specific objectives." },
      { title: "Methods", level: 1 },
      { title: "Study design", level: 2 },
      { title: "Setting and population", level: 2 },
      { title: "Eligibility criteria", level: 2 },
      { title: "Sample size and sampling", level: 2 },
      { title: "Study variables and operational definitions", level: 2, hint: DEFINITIONS_HINT },
      { title: "Data collection", level: 2 },
      { title: "Quality control", level: 2, hint: "Training, piloting of tools, supervision and checks on data quality." },
      { title: "Data management and analysis", level: 2 },
      { title: "Ethical considerations", level: 1 },
      { title: "Limitations", level: 1, hint: "Expected limitations and how you will reduce them." },
      { title: "Work plan and timeline", level: 1 },
      { title: "Budget", level: 1 },
      { title: "Dissemination plan", level: 1 },
      { title: "Appendices", level: 1, hint: "For example the consent form, data collection tool and budget justification." },
    ],
  },
  { id: "original_article", name: "Original research article", description: "Introduction, methods, results and discussion (IMRaD).", sections: IMRAD },
  {
    id: "observational_article",
    name: "Observational study article (STROBE)",
    description: "Cohort, case-control and cross-sectional studies. Headings in the order of the STROBE checklist.",
    guideline: "STROBE. Use the full checklist for your design to confirm every item is reported.",
    sections: [
      { title: "Abstract", level: 1, hint: "Name the design in the title or abstract, and give a balanced summary of what was done and found." },
      { title: "Introduction", level: 1 },
      { title: "Background and rationale", level: 2 },
      { title: "Objectives", level: 2, hint: "Specific objectives, including any prespecified hypotheses." },
      { title: "Methods", level: 1 },
      { title: "Study design", level: 2 },
      { title: "Setting", level: 2, hint: "Locations and dates of recruitment, exposure, follow-up and data collection." },
      { title: "Participants", level: 2, hint: "Eligibility criteria, sources and methods of selection." },
      { title: "Variables", level: 2, hint: "Define outcomes, exposures, predictors, potential confounders and effect modifiers." },
      { title: "Data sources and measurement", level: 2 },
      { title: "Bias", level: 2, hint: "Efforts to address potential sources of bias." },
      { title: "Study size", level: 2, hint: "How the study size was arrived at." },
      { title: "Quantitative variables", level: 2, hint: "How they were handled in the analyses, and any groupings chosen." },
      { title: "Statistical methods", level: 2, hint: "Including confounding control, subgroups, missing data and sensitivity analyses." },
      ETHICS_SECTION,
      { title: "Results", level: 1 },
      { title: "Participants", level: 2, hint: "Numbers at each stage, with reasons for non-participation. Consider a flow diagram." },
      { title: "Descriptive data", level: 2 },
      { title: "Outcome data", level: 2 },
      { title: "Main results", level: 2, hint: "Unadjusted and adjusted estimates with 95% confidence intervals." },
      { title: "Other analyses", level: 2 },
      { title: "Discussion", level: 1 },
      { title: "Key results", level: 2 },
      { title: "Limitations", level: 2 },
      { title: "Interpretation", level: 2 },
      { title: "Generalisability", level: 2 },
      { title: "Funding", level: 1 },
    ],
  },
  {
    id: "trial_article",
    name: "Randomised trial article (CONSORT)",
    description: "Randomised controlled trials. Headings in the order of the CONSORT 2025 checklist.",
    guideline: "CONSORT 2025. Use the full checklist, and any extension for your trial design, to confirm every item is reported.",
    sections: [
      { title: "Abstract", level: 1, hint: "Identify the study as a randomised trial. See the CONSORT checklist for abstracts." },
      { title: "Open science", level: 1 },
      { title: "Trial registration", level: 2, hint: "Registry name, number and date." },
      { title: "Protocol and statistical analysis plan", level: 2, hint: "Where they can be accessed." },
      { title: "Data sharing", level: 2 },
      { title: "Funding and conflicts of interest", level: 2 },
      { title: "Introduction", level: 1 },
      { title: "Background and rationale", level: 2 },
      { title: "Objectives", level: 2 },
      { title: "Methods", level: 1 },
      { title: "Patient and public involvement", level: 2 },
      { title: "Trial design", level: 2, hint: "Including allocation ratio, and any changes after the trial began." },
      { title: "Trial setting", level: 2 },
      { title: "Eligibility criteria", level: 2 },
      { title: "Intervention and comparator", level: 2, hint: "Enough detail to allow replication." },
      { title: "Outcomes", level: 2, hint: "Prespecified primary and secondary outcomes, how and when assessed." },
      { title: "Harms", level: 2 },
      { title: "Sample size", level: 2 },
      { title: "Randomisation", level: 2, hint: "Sequence generation, allocation concealment and who implemented each step." },
      { title: "Blinding", level: 2 },
      { title: "Statistical methods", level: 2 },
      ETHICS_SECTION,
      { title: "Results", level: 1 },
      { title: "Participant flow", level: 2, hint: "Include the CONSORT flow diagram." },
      { title: "Recruitment", level: 2 },
      { title: "Baseline data", level: 2 },
      { title: "Numbers analysed", level: 2 },
      { title: "Outcomes and estimation", level: 2, hint: "Effect size with 95% confidence interval for each outcome." },
      { title: "Harms", level: 2 },
      { title: "Ancillary analyses", level: 2 },
      { title: "Discussion", level: 1 },
      { title: "Interpretation", level: 2 },
      { title: "Limitations", level: 2 },
    ],
  },
  {
    id: "diagnostic_accuracy_article",
    name: "Diagnostic accuracy article (STARD)",
    description: "Studies of a test's sensitivity and specificity. Headings in the order of the STARD 2015 checklist.",
    guideline: "STARD 2015. Use the full checklist to confirm every item is reported.",
    sections: [
      { title: "Abstract", level: 1, hint: "Identify it as a diagnostic accuracy study using at least one measure of accuracy." },
      { title: "Introduction", level: 1 },
      { title: "Scientific and clinical background", level: 2, hint: "Including the intended use and clinical role of the index test." },
      { title: "Study objectives and hypotheses", level: 2 },
      { title: "Methods", level: 1 },
      { title: "Study design", level: 2, hint: "Whether data collection was planned before (prospective) or after (retrospective) the tests." },
      { title: "Participants", level: 2, hint: "Eligibility, how they were identified, setting, dates, consecutive or random sample." },
      { title: "Test methods", level: 2, hint: "Index test and reference standard, positivity cut-offs, blinding of readers." },
      { title: "Analysis", level: 2, hint: "Methods for estimating accuracy, handling indeterminate results and missing data, intended sample size." },
      ETHICS_SECTION,
      { title: "Results", level: 1 },
      { title: "Participants", level: 2, hint: "Flow diagram, baseline characteristics, distribution of severity and alternative diagnoses." },
      { title: "Test results", level: 2, hint: "Cross tabulation against the reference standard, accuracy estimates with 95% CIs, adverse events." },
      { title: "Discussion", level: 1 },
      { title: "Limitations", level: 2 },
      { title: "Implications for practice", level: 2 },
      { title: "Other information", level: 1, hint: "Registration, where the protocol can be accessed, funding." },
    ],
  },
  {
    id: "qualitative_article",
    name: "Qualitative study article (SRQR)",
    description: "Interview, focus group and other qualitative studies. Headings in the order of the SRQR checklist.",
    guideline: "SRQR. Use the full checklist to confirm every item is reported.",
    sections: [
      { title: "Abstract", level: 1, hint: "Identify the study as qualitative in the title or abstract, and summarise its purpose, methods, findings and conclusions." },
      { title: "Introduction", level: 1 },
      { title: "Problem formulation", level: 2, hint: "The problem studied, what is known about it, and why it matters." },
      { title: "Purpose or research question", level: 2 },
      { title: "Methods", level: 1 },
      { title: "Qualitative approach and research paradigm", level: 2, hint: "For example phenomenology or grounded theory, the paradigm, and why they suit the question." },
      { title: "Researcher characteristics and reflexivity", level: 2, hint: "Who collected and analysed the data, their relationship to participants, and how that may have shaped the work." },
      { title: "Context", level: 2, hint: "The setting and site, and what about them matters for the findings." },
      { title: "Sampling strategy", level: 2, hint: "How participants or documents were chosen, and how you decided when to stop, for example data saturation." },
      { title: "Ethical issues pertaining to human subjects", level: 2, hint: "Approval body, consent, and how confidentiality was protected." },
      { title: "Data collection methods", level: 2 },
      { title: "Data collection instruments and technologies", level: 2, hint: "Interview or discussion guides, recording devices, and whether the guide changed during the study." },
      { title: "Units of study", level: 2, hint: "The number and relevant characteristics of participants, documents or events included." },
      { title: "Data processing", level: 2, hint: "Transcription, translation, data management and de-identification." },
      { title: "Data analysis", level: 2, hint: "How themes or categories were developed, by whom, and with what software." },
      { title: "Techniques to enhance trustworthiness", level: 2, hint: "For example member checking, an audit trail or triangulation." },
      { title: "Results", level: 1 },
      { title: "Synthesis and interpretation", level: 2, hint: "The main findings, such as themes, and how they relate to each other and to theory." },
      { title: "Links to empirical data", level: 2, hint: "Quotations, field notes or other evidence for each finding." },
      { title: "Discussion", level: 1 },
      { title: "Integration with prior work, implications and transferability", level: 2 },
      { title: "Limitations", level: 2 },
      { title: "Other information", level: 1 },
      { title: "Conflicts of interest", level: 2 },
      { title: "Funding", level: 2 },
    ],
  },
  {
    id: "systematic_review",
    name: "Systematic review",
    description: "Headings in the order of the PRISMA 2020 checklist.",
    guideline: "PRISMA 2020. Use the full checklist to confirm every item is reported.",
    sections: [
      { title: "Abstract", level: 1, hint: "See the PRISMA 2020 abstract checklist." },
      { title: "Introduction", level: 1 },
      { title: "Rationale", level: 2 },
      { title: "Objectives", level: 2, hint: "State the question using PICO or an equivalent framework." },
      { title: "Methods", level: 1 },
      { title: "Protocol and registration", level: 2, hint: "Registration number, for example in PROSPERO, and any amendments." },
      { title: "Eligibility criteria", level: 2 },
      { title: "Information sources", level: 2, hint: "Databases, registers, other sources and the date each was last searched." },
      { title: "Search strategy", level: 2, hint: "The full strategy for every database." },
      { title: "Selection process", level: 2 },
      { title: "Data collection and items", level: 2 },
      { title: "Risk of bias assessment", level: 2 },
      { title: "Synthesis methods", level: 2 },
      { title: "Results", level: 1 },
      { title: "Study selection", level: 2, hint: "Include the flow diagram." },
      { title: "Study characteristics", level: 2 },
      { title: "Risk of bias in studies", level: 2 },
      { title: "Results of syntheses", level: 2 },
      { title: "Certainty of evidence", level: 2 },
      { title: "Discussion", level: 1 },
      { title: "Limitations", level: 2 },
      { title: "Conclusions", level: 2 },
      { title: "Other information", level: 1, hint: "Registration, funding, competing interests, data availability." },
    ],
  },
  {
    id: "case_report",
    name: "Case report",
    description: "Headings in the order of the CARE guideline.",
    guideline: "CARE. Use the full checklist to confirm every item is reported.",
    sections: [
      { title: "Abstract", level: 1 },
      { title: "Introduction", level: 1, hint: "Why this case is worth reporting." },
      { title: "Patient information", level: 1, hint: "De-identified demographics, main concerns, relevant history." },
      { title: "Clinical findings", level: 1 },
      { title: "Timeline", level: 1 },
      { title: "Diagnostic assessment", level: 1 },
      { title: "Therapeutic intervention", level: 1 },
      { title: "Follow-up and outcomes", level: 1 },
      { title: "Discussion", level: 1, hint: "Strengths, limitations and the relevant literature." },
      { title: "Patient perspective", level: 1 },
      { title: "Informed consent", level: 1, hint: "State that the patient gave consent. Many journals require it." },
    ],
  },
  {
    id: "thesis",
    name: "Thesis",
    description: "Front matter, introduction, literature review, methods, results, discussion and appendices.",
    sections: [
      { title: "Declaration", level: 1 },
      { title: "Abstract", level: 1 },
      { title: "Acknowledgements", level: 1 },
      { title: "List of abbreviations", level: 1 },
      { title: "Chapter 1: Introduction", level: 1 },
      { title: "Background", level: 2 },
      { title: "Problem statement", level: 2 },
      { title: "Justification", level: 2, hint: "Who will use the findings and how." },
      { title: "Objectives", level: 2 },
      { title: "Operational definitions", level: 2, hint: DEFINITIONS_HINT },
      { title: "Chapter 2: Literature review", level: 1, hint: LIT_REVIEW_HINT },
      { title: "Conceptual framework", level: 2, hint: FRAMEWORK_HINT },
      { title: "Chapter 3: Methods", level: 1, hint: PAST_TENSE_HINT },
      { title: "Study design and setting", level: 2 },
      { title: "Population and sampling", level: 2 },
      { title: "Data collection", level: 2 },
      { title: "Quality control", level: 2, hint: "Training, piloting of tools, supervision and checks on data quality." },
      { title: "Data analysis", level: 2 },
      { title: "Ethical considerations", level: 2 },
      { title: "Amendments and deviations", level: 2, hint: AMENDMENTS_HINT },
      { title: "Chapter 4: Results", level: 1, hint: RESULTS_HINT },
      { title: "Chapter 5: Discussion", level: 1 },
      { title: "Study limitations", level: 2 },
      { title: "Chapter 6: Conclusions and recommendations", level: 1 },
      { title: "Appendices", level: 1 },
    ],
  },
  {
    id: "dissertation",
    name: "Dissertation",
    description: "Research questions and hypotheses, a separate theoretical framework, and appendices.",
    sections: [
      { title: "Declaration", level: 1 },
      { title: "Abstract", level: 1 },
      { title: "Acknowledgements", level: 1 },
      { title: "List of abbreviations", level: 1 },
      { title: "Chapter 1: Introduction", level: 1 },
      { title: "Background to the study", level: 2 },
      { title: "Statement of the problem", level: 2 },
      { title: "Research questions and hypotheses", level: 2 },
      { title: "Significance of the study", level: 2 },
      { title: "Scope and delimitations", level: 2 },
      { title: "Chapter 2: Literature review", level: 1 },
      { title: "Theoretical or conceptual framework", level: 2, hint: FRAMEWORK_HINT },
      { title: "Chapter 3: Research methodology", level: 1, hint: PAST_TENSE_HINT },
      { title: "Research design", level: 2 },
      { title: "Study population and sampling", level: 2 },
      { title: "Instruments and data collection", level: 2 },
      { title: "Validity, reliability and rigour", level: 2 },
      { title: "Data analysis", level: 2 },
      { title: "Ethical considerations", level: 2 },
      { title: "Amendments and deviations", level: 2, hint: AMENDMENTS_HINT },
      { title: "Chapter 4: Findings", level: 1, hint: RESULTS_HINT },
      { title: "Chapter 5: Discussion of findings", level: 1 },
      { title: "Chapter 6: Conclusions, implications and recommendations", level: 1 },
      { title: "Limitations and further research", level: 2 },
      { title: "Appendices", level: 1 },
    ],
  },
  {
    id: "review_report",
    name: "Review report",
    description: "The full report of a systematic or scoping review, for a degree or a funder: PRISMA order, with room for every table and the flow diagram.",
    guideline: "PRISMA 2020. Use the full checklist to confirm every item is reported.",
    sections: [
      { title: "Declaration", level: 1 },
      { title: "Abstract", level: 1 },
      { title: "List of abbreviations", level: 1 },
      { title: "Chapter 1: Introduction", level: 1 },
      { title: "Rationale", level: 2 },
      { title: "Objectives", level: 2 },
      { title: "Chapter 2: Methods", level: 1, hint: PAST_TENSE_HINT },
      { title: "Protocol and registration", level: 2 },
      { title: "Eligibility criteria", level: 2 },
      { title: "Information sources", level: 2 },
      { title: "Search strategy", level: 2 },
      { title: "Selection process", level: 2 },
      { title: "Data collection and items", level: 2 },
      { title: "Risk of bias assessment", level: 2 },
      { title: "Synthesis methods", level: 2 },
      { title: "Amendments to the review protocol", level: 2, hint: AMENDMENTS_HINT },
      { title: "Chapter 3: Results", level: 1, hint: RESULTS_HINT },
      { title: "Study selection", level: 2, hint: "Include the flow diagram." },
      { title: "Study characteristics", level: 2 },
      { title: "Risk of bias in studies", level: 2 },
      { title: "Results of syntheses", level: 2 },
      { title: "Certainty of evidence", level: 2 },
      { title: "Chapter 4: Discussion", level: 1 },
      { title: "Limitations", level: 2 },
      { title: "Chapter 5: Conclusions and recommendations", level: 1 },
      { title: "Appendices", level: 1, hint: "The full search strategies, the data extraction form and the excluded studies with reasons." },
    ],
  },
  {
    id: "study_report",
    name: "Study report",
    description: "The full report of a secondary analysis of existing data: the analysis plan, the data used, the results by objective and their meaning.",
    sections: [
      { title: "Abstract", level: 1 },
      { title: "List of abbreviations", level: 1 },
      { title: "Chapter 1: Introduction", level: 1 },
      { title: "Background", level: 2 },
      { title: "Objectives", level: 2 },
      { title: "Chapter 2: Methods", level: 1, hint: PAST_TENSE_HINT },
      { title: "Data source", level: 2, hint: "Where the data came from, who collected it, when, and how you were given access." },
      { title: "Study population", level: 2 },
      { title: "Variables", level: 2 },
      { title: "Data analysis", level: 2 },
      { title: "Ethical considerations", level: 2, hint: "Approval or waiver for using existing data, and how confidentiality was kept." },
      { title: "Changes to the analysis plan", level: 2, hint: AMENDMENTS_HINT },
      { title: "Chapter 3: Results", level: 1, hint: RESULTS_HINT },
      { title: "Chapter 4: Discussion", level: 1 },
      { title: "Limitations", level: 2, hint: "Limits of data collected for another purpose: missing variables, measurement and selection." },
      { title: "Chapter 5: Conclusions and recommendations", level: 1 },
      { title: "Appendices", level: 1 },
    ],
  },
  {
    id: "narrative_review",
    name: "Narrative review",
    description: "A review of the literature on a topic for a journal, organised by theme, without the formal methods of a systematic review.",
    sections: [
      { title: "Abstract", level: 1, hint: "Most journals ask for an unstructured abstract of about 250 words." },
      { title: "Introduction", level: 1, hint: "Why the topic matters now and what the review covers." },
      { title: "Methods", level: 1, hint: "Where and how you searched, the years covered and how you chose what to include. Brief, but enough to judge the coverage." },
      { title: "Theme 1", level: 1, hint: "One heading per theme. Rename these, and add or remove themes." },
      { title: "Theme 2", level: 1 },
      { title: "Theme 3", level: 1 },
      { title: "Discussion", level: 1, hint: "What the literature shows together, where it disagrees, and the gaps." },
      { title: "Conclusion", level: 1 },
    ],
  },
  {
    id: "conference_abstract",
    name: "Conference abstract",
    description: "A short structured abstract. Check the call for abstracts for the exact word limit.",
    wordTarget: 300,
    sections: [
      { title: "Background", level: 2 },
      { title: "Methods", level: 2 },
      { title: "Results", level: 2 },
      { title: "Conclusions", level: 2 },
    ],
  },
  {
    id: "literature_review",
    name: "Literature review (protocol chapter two)",
    description: "Chapter two of a study protocol: what is known, under headings by theme or by objective, ending with the gap in the literature.",
    sections: LIT_REVIEW_SECTIONS,
  },
  {
    id: "protocol",
    name: "Study protocol",
    description: "The full protocol from the protocol builder: front matter, introduction, literature review, methodology, references and appendices.",
    sections: PROTOCOL_SECTIONS,
  },
];

/** The report documents the Dissertation builder makes (plan PR 43): written from the REC-approved protocol, results by objective. */
export const REPORT_TEMPLATES = new Set<TemplateId>(["thesis", "dissertation", "review_report", "study_report"]);
export const isReportTemplate = (id: TemplateId) => REPORT_TEMPLATES.has(id);

/** The journal-style documents the Manuscript builder makes. Reports belong to the Dissertation builder; proposals and blanks to neither. */
const ARTICLE_TEMPLATES = new Set<TemplateId>([
  "original_article", "observational_article", "trial_article", "diagnostic_accuracy_article", "qualitative_article",
  "systematic_review", "case_report", "narrative_review", "conference_abstract",
]);

/** The Writing page a document returns to: the Manuscript builder's for an article, the default (first stage holding Writing) otherwise. */
export function writingListHref(studyId: string, id: TemplateId): string {
  return ARTICLE_TEMPLATES.has(id) ? `/studies/${studyId}/writing?stage=manuscript` : `/studies/${studyId}/writing`;
}

export const TEMPLATE_IDS = TEMPLATES.map((t) => t.id) as TemplateId[];
export const isTemplateId = (v: unknown): v is TemplateId => typeof v === "string" && (TEMPLATE_IDS as string[]).includes(v);
export const getTemplate = (id: TemplateId): Template => TEMPLATES.find((t) => t.id === id) ?? TEMPLATES[0];

/** The template's headings; with a protocol snapshot, matching headings also get that protocol's text as linked blocks. */
export function buildTemplateDoc(id: TemplateId, protocol?: ProtocolSnapshot | null): Doc {
  const t = getTemplate(id);
  if (!t.sections.length) return { type: "doc", content: [{ type: "paragraph" }] };
  const blocks = protocol ? blocksForSections(id, t.sections.map((s) => s.title), protocol) : [];
  const content: DocNode[] = [];
  t.sections.forEach((s, i) => {
    content.push({ type: "heading", attrs: { level: s.level }, content: [{ type: "text", text: s.title }] });
    for (const b of blocks[i] ?? []) {
      const node = protocol && protocolBlockNode(b, protocol);
      if (node) content.push(node);
    }
    content.push({ type: "paragraph" });
  });
  return { type: "doc", content };
}

/** Hint for a heading, matched by its current text, so it still shows after the user edits the document. */
export function hintFor(id: TemplateId, headingText: string): string | undefined {
  const norm = (s: string) => s.trim().toLowerCase();
  return getTemplate(id).sections.find((s) => norm(s.title) === norm(headingText))?.hint;
}

/** The manuscript template for each reporting guideline, so writing and the reporting checklists agree. */
const TEMPLATE_FOR_CHECKLIST: Record<string, TemplateId> = {
  prisma: "systematic_review",
  care: "case_report",
  strobe: "observational_article",
  consort: "trial_article",
  stard: "diagnostic_accuracy_article",
};

/**
 * The template that best fits a study, from its protocol. The guideline comes from suggestChecklist, the same rule the
 * reporting checklists use. While the protocol is a draft the study is still being proposed, so a primary study starts on the
 * research proposal; reviews and case reports have no separate proposal stage here. A registered qualitative study is written up
 * with the SRQR headings; mixed-methods studies stay on the general article. Only a starting choice.
 */
export function templateForStudy(studyDesign: string | null | undefined, protocolStatus: string | null | undefined): TemplateId {
  if (/narrative review/i.test(studyDesign ?? "")) return "narrative_review";
  const checklist = suggestChecklist(studyDesign);
  if (checklist === "prisma" || checklist === "care") return TEMPLATE_FOR_CHECKLIST[checklist];
  if (protocolStatus !== "registered") return "research_proposal";
  if (designFamily(studyDesign) === "qualitative") return "qualitative_article";
  return (checklist && TEMPLATE_FOR_CHECKLIST[checklist]) || "original_article";
}

export type LiteratureReviewMode = "objective" | "theme";

/**
 * Chapter two for a protocol: the template's headings, with one heading per specific objective ("Specific objective 1: To ...") or per
 * theme the author named, between the search strategy and the gap in the literature. Headings only, like every template.
 */
export function buildLiteratureReviewDoc(mode: LiteratureReviewMode, items: string[]): Doc {
  const heads = items.map((t) => t.replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, 20)
    .map((t, i) => (mode === "objective" ? `Specific objective ${i + 1}: ${t}` : t).slice(0, 300));
  const content: DocNode[] = [];
  const add = (title: string, level: number) => content.push({ type: "heading", attrs: { level }, content: [{ type: "text", text: title }] }, { type: "paragraph" });
  const [intro, search, gap] = LIT_REVIEW_SECTIONS;
  add(intro.title, 1);
  add(search.title, 1);
  for (const h of heads) add(h, 1);
  add(gap.title, 1);
  return { type: "doc", content };
}
