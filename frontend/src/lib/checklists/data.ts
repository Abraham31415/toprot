// Reporting guidelines as checklists. Each item is a short topic label written for ToProt, numbered as in the official checklist, so a
// researcher can find the matching item in the official document (linked below) and read its full wording there. The official wording
// is not reproduced. Nothing here is scored: the researcher marks each item themselves.
import { formulaSafe } from "@/lib/csv-safe";

export type ChecklistId = "strobe" | "consort" | "consort2010" | "prisma" | "prisma_scr" | "prisma_p" | "stard" | "care";
export type ChecklistItem = { key: string; section: string; topic: string };
export type Checklist = {
  id: ChecklistId; name: string; fullName: string; forDesigns: string;
  /** The published statement, as a reference the researcher can check. */
  citation: string; doi: string; url: string;
  items: ChecklistItem[];
  /** Replaced by a newer statement. Shown only to projects that already have marks for it, so those marks are never lost. */
  supersededBy?: ChecklistId;
};

const items = (rows: [string, string, string][]): ChecklistItem[] => rows.map(([key, section, topic]) => ({ key, section, topic }));

export const CHECKLISTS: Checklist[] = [
  {
    id: "strobe", name: "STROBE", fullName: "Strengthening the Reporting of Observational Studies in Epidemiology",
    forDesigns: "Cohort, case-control and cross-sectional studies",
    citation: "von Elm E, Altman DG, Egger M, Pocock SJ, Gøtzsche PC, Vandenbroucke JP. The Strengthening the Reporting of Observational Studies in Epidemiology (STROBE) statement: guidelines for reporting observational studies. Lancet. 2007;370(9596):1453-7.",
    doi: "10.1016/S0140-6736(07)61602-X", url: "https://www.equator-network.org/reporting-guidelines/strobe/",
    items: items([
      ["1", "Title and abstract", "Study design named in the title or abstract, and an informative, balanced abstract"],
      ["2", "Introduction", "Scientific background and rationale"],
      ["3", "Introduction", "Specific objectives, including any prespecified hypotheses"],
      ["4", "Methods", "Key elements of the study design, early in the paper"],
      ["5", "Methods", "Setting, locations and relevant dates"],
      ["6", "Methods", "Eligibility criteria, sources and methods of selecting participants (and matching, if any)"],
      ["7", "Methods", "All outcomes, exposures, predictors, confounders and effect modifiers defined"],
      ["8", "Methods", "Data sources and measurement methods for each variable"],
      ["9", "Methods", "Efforts to address potential sources of bias"],
      ["10", "Methods", "How the study size was arrived at"],
      ["11", "Methods", "How quantitative variables were handled, including any groupings"],
      ["12", "Methods", "Statistical methods, including confounding, subgroups, missing data, loss to follow-up and sensitivity analyses"],
      ["13", "Results", "Numbers of participants at each stage, reasons for non-participation, and a flow diagram if useful"],
      ["14", "Results", "Characteristics of participants, missing data per variable, and follow-up time where relevant"],
      ["15", "Results", "Outcome events or summary measures"],
      ["16", "Results", "Unadjusted and adjusted estimates with precision, confounders adjusted for, and category boundaries"],
      ["17", "Results", "Other analyses: subgroups, interactions and sensitivity analyses"],
      ["18", "Discussion", "Key results in relation to the objectives"],
      ["19", "Discussion", "Limitations, including sources of bias or imprecision"],
      ["20", "Discussion", "Cautious overall interpretation in the light of the evidence"],
      ["21", "Discussion", "Generalisability (external validity)"],
      ["22", "Other information", "Funding and the role of funders"],
    ]),
  },
  {
    id: "consort", name: "CONSORT", fullName: "Consolidated Standards of Reporting Trials (2025)",
    forDesigns: "Randomised controlled trials",
    citation: "Hopewell S, Chan AW, Collins GS, Hróbjartsson A, Moher D, Schulz KF, et al. CONSORT 2025 statement: updated guideline for reporting randomised trials. BMJ. 2025;389:e081123.",
    doi: "10.1136/bmj-2024-081123", url: "https://www.consort-spirit.org/",
    items: items([
      ["1a", "Title and abstract", "Identified as a randomised trial in the title"],
      ["1b", "Title and abstract", "Structured summary of design, methods, results and conclusions"],
      ["2", "Open science", "Trial registry, registration number with link, and date registered"],
      ["3", "Open science", "Where the protocol and statistical analysis plan can be found"],
      ["4", "Open science", "Where and how participant data, code and materials can be accessed"],
      ["5a", "Open science", "Funding and other support, and the funders' role"],
      ["5b", "Open science", "Authors' financial and other conflicts of interest"],
      ["6", "Introduction", "Scientific background and rationale"],
      ["7", "Introduction", "Specific objectives about benefits and harms"],
      ["8", "Methods", "Patient or public involvement in design, conduct and reporting"],
      ["9", "Methods", "Trial design, allocation ratio and framework (e.g. superiority)"],
      ["10", "Methods", "Important changes after the trial began, including unplanned outcomes or analyses"],
      ["11", "Methods", "Settings and locations where the trial took place"],
      ["12a", "Methods", "Eligibility criteria for participants"],
      ["12b", "Methods", "Eligibility criteria for sites and people delivering the interventions, if relevant"],
      ["13", "Methods", "Intervention and comparator in enough detail to replicate"],
      ["14", "Methods", "Prespecified outcomes: variable, metric, aggregation and time point"],
      ["15", "Methods", "How harms were defined and assessed"],
      ["16a", "Methods", "How sample size was determined, with all assumptions"],
      ["16b", "Methods", "Interim analyses and stopping guidelines"],
      ["17a", "Randomisation", "Who generated the allocation sequence, and how"],
      ["17b", "Randomisation", "Type of randomisation and any restriction"],
      ["18", "Randomisation", "Allocation concealment mechanism"],
      ["19", "Randomisation", "Whether those enrolling and assigning participants could see the sequence"],
      ["20a", "Methods", "Blinding: who was blinded after assignment"],
      ["20b", "Methods", "How blinding was achieved, and similarity of interventions"],
      ["21a", "Methods", "Statistical methods comparing groups, including for harms"],
      ["21b", "Methods", "Who was included in each analysis, and in which group"],
      ["21c", "Methods", "How missing data were handled"],
      ["21d", "Methods", "Additional analyses, prespecified or post hoc"],
      ["22a", "Results", "Participant flow per group: randomised, treated and analysed (flow diagram)"],
      ["22b", "Results", "Losses and exclusions after randomisation, with reasons"],
      ["23a", "Results", "Dates of recruitment and follow-up for benefits and harms"],
      ["23b", "Results", "Why the trial ended or was stopped, if relevant"],
      ["24a", "Results", "Intervention and comparator as actually delivered, including adherence"],
      ["24b", "Results", "Concomitant care received in each group"],
      ["25", "Results", "Table of baseline characteristics per group"],
      ["26", "Results", "Outcomes per group: numbers analysed, results, effect sizes and precision"],
      ["27", "Results", "All harms or unintended events per group"],
      ["28", "Results", "Other analyses, prespecified or post hoc"],
      ["29", "Discussion", "Interpretation consistent with results, balancing benefits and harms"],
      ["30", "Discussion", "Limitations: bias, imprecision, generalisability and multiplicity"],
    ]),
  },
  {
    id: "consort2010", name: "CONSORT 2010", fullName: "Consolidated Standards of Reporting Trials (2010, replaced by CONSORT 2025)", supersededBy: "consort",
    forDesigns: "Randomised controlled trials",
    citation: "Schulz KF, Altman DG, Moher D; CONSORT Group. CONSORT 2010 Statement: updated guidelines for reporting parallel group randomised trials. BMJ. 2010;340:c332.",
    doi: "10.1136/bmj.c332", url: "https://www.equator-network.org/reporting-guidelines/consort/",
    items: items([
      ["1a", "Title and abstract", "Identified as a randomised trial in the title"],
      ["1b", "Title and abstract", "Structured summary of design, methods, results and conclusions"],
      ["2a", "Introduction", "Scientific background and rationale"],
      ["2b", "Introduction", "Specific objectives or hypotheses"],
      ["3a", "Methods", "Trial design, including allocation ratio"],
      ["3b", "Methods", "Important changes to methods after the trial began, with reasons"],
      ["4a", "Methods", "Eligibility criteria for participants"],
      ["4b", "Methods", "Settings and locations of data collection"],
      ["5", "Methods", "Interventions for each group, in enough detail to replicate"],
      ["6a", "Methods", "Prespecified primary and secondary outcomes, with how and when assessed"],
      ["6b", "Methods", "Changes to trial outcomes after the trial began, with reasons"],
      ["7a", "Methods", "How sample size was determined"],
      ["7b", "Methods", "Interim analyses and stopping guidelines, where applicable"],
      ["8a", "Randomisation", "Method used to generate the allocation sequence"],
      ["8b", "Randomisation", "Type of randomisation and any restriction"],
      ["9", "Randomisation", "Allocation concealment mechanism"],
      ["10", "Randomisation", "Who generated the sequence, enrolled participants and assigned interventions"],
      ["11a", "Methods", "Blinding: who was blinded and how"],
      ["11b", "Methods", "Similarity of interventions, if relevant"],
      ["12a", "Methods", "Statistical methods for primary and secondary outcomes"],
      ["12b", "Methods", "Methods for additional analyses such as subgroups and adjusted analyses"],
      ["13a", "Results", "Participant flow: numbers randomised, treated and analysed per group (a flow diagram is strongly recommended)"],
      ["13b", "Results", "Losses and exclusions after randomisation, with reasons"],
      ["14a", "Results", "Dates of recruitment and follow-up"],
      ["14b", "Results", "Why the trial ended or was stopped"],
      ["15", "Results", "Baseline demographic and clinical characteristics per group"],
      ["16", "Results", "Numbers analysed per group and whether by original assigned groups"],
      ["17a", "Results", "Results per group for each outcome, with effect size and precision"],
      ["17b", "Results", "Absolute and relative effect sizes for binary outcomes"],
      ["18", "Results", "Results of any other analyses, prespecified or exploratory"],
      ["19", "Results", "All important harms or unintended effects per group"],
      ["20", "Discussion", "Limitations, sources of bias, imprecision and multiplicity"],
      ["21", "Discussion", "Generalisability of the findings"],
      ["22", "Discussion", "Interpretation consistent with results, balancing benefits and harms"],
      ["23", "Other information", "Registration number and name of trial registry"],
      ["24", "Other information", "Where the full trial protocol can be accessed"],
      ["25", "Other information", "Sources of funding and role of funders"],
    ]),
  },
  {
    id: "prisma", name: "PRISMA", fullName: "Preferred Reporting Items for Systematic reviews and Meta-Analyses (2020)",
    forDesigns: "Systematic reviews and meta-analyses",
    citation: "Page MJ, McKenzie JE, Bossuyt PM, Boutron I, Hoffmann TC, Mulrow CD, et al. The PRISMA 2020 statement: an updated guideline for reporting systematic reviews. BMJ. 2021;372:n71.",
    doi: "10.1136/bmj.n71", url: "https://www.equator-network.org/reporting-guidelines/prisma/",
    items: items([
      ["1", "Title", "Identified as a systematic review"],
      ["2", "Abstract", "Abstract following the PRISMA 2020 for Abstracts checklist"],
      ["3", "Introduction", "Rationale in the context of existing knowledge"],
      ["4", "Introduction", "Explicit objectives or questions"],
      ["5", "Methods", "Inclusion and exclusion criteria and how studies were grouped for the syntheses"],
      ["6", "Methods", "All information sources searched, with the date last searched"],
      ["7", "Methods", "Full search strategies for all databases, registers and websites"],
      ["8", "Methods", "Selection process: how many reviewers, independently or not, and any automation"],
      ["9", "Methods", "Data collection process"],
      ["10a", "Methods", "Outcomes for which data were sought"],
      ["10b", "Methods", "Other variables for which data were sought"],
      ["11", "Methods", "Methods to assess risk of bias in the included studies"],
      ["12", "Methods", "Effect measures for each outcome"],
      ["13a", "Methods", "Which studies were eligible for each synthesis"],
      ["13b", "Methods", "Data preparation for synthesis, such as handling missing statistics"],
      ["13c", "Methods", "Methods to tabulate or display results"],
      ["13d", "Methods", "Methods to synthesise results, including model and heterogeneity"],
      ["13e", "Methods", "Methods to explore causes of heterogeneity"],
      ["13f", "Methods", "Sensitivity analyses"],
      ["14", "Methods", "Methods to assess risk of bias due to missing results (reporting biases)"],
      ["15", "Methods", "Methods to assess certainty or confidence in the body of evidence"],
      ["16a", "Results", "Results of the search and selection, ideally with a flow diagram"],
      ["16b", "Results", "Studies that seemed to meet the criteria but were excluded, with reasons"],
      ["17", "Results", "Each included study, cited, with its characteristics"],
      ["18", "Results", "Risk of bias for each included study"],
      ["19", "Results", "For each study and outcome, summary statistics and effect estimates with precision"],
      ["20a", "Results", "For each synthesis, characteristics and risk of bias of contributing studies"],
      ["20b", "Results", "Results of all statistical syntheses, with heterogeneity"],
      ["20c", "Results", "Results of investigations of possible causes of heterogeneity"],
      ["20d", "Results", "Results of sensitivity analyses"],
      ["21", "Results", "Assessments of risk of bias due to missing results"],
      ["22", "Results", "Assessments of certainty or confidence in the evidence"],
      ["23a", "Discussion", "General interpretation in the context of other evidence"],
      ["23b", "Discussion", "Limitations of the evidence included"],
      ["23c", "Discussion", "Limitations of the review processes"],
      ["23d", "Discussion", "Implications for practice, policy and future research"],
      ["24a", "Other information", "Registration information, or a statement that it was not registered"],
      ["24b", "Other information", "Where the protocol can be accessed, or that none was prepared"],
      ["24c", "Other information", "Amendments to registration or protocol"],
      ["25", "Other information", "Sources of support and role of funders"],
      ["26", "Other information", "Competing interests of review authors"],
      ["27", "Other information", "Availability of data, code and other materials"],
    ]),
  },
  {
    id: "prisma_scr", name: "PRISMA-ScR", fullName: "PRISMA extension for Scoping Reviews (2018)",
    forDesigns: "Scoping reviews",
    citation: "Tricco AC, Lillie E, Zarin W, O'Brien KK, Colquhoun H, Levac D, et al. PRISMA Extension for Scoping Reviews (PRISMA-ScR): checklist and explanation. Ann Intern Med. 2018;169(7):467-73.",
    doi: "10.7326/M18-0850", url: "https://www.equator-network.org/reporting-guidelines/prisma-scr/",
    items: items([
      ["1", "Title", "Identified as a scoping review"],
      ["2", "Abstract", "Structured summary: background, objectives, eligibility, sources, charting, results and conclusions"],
      ["3", "Introduction", "Rationale in the context of what is already known, and why a scoping review suits the question"],
      ["4", "Introduction", "Objectives or questions, with their key elements (such as population, concept and context)"],
      ["5", "Methods", "Whether a protocol exists, where to find it, and registration details"],
      ["6", "Methods", "Characteristics of the sources of evidence used as eligibility criteria, with the rationale"],
      ["7", "Methods", "All information sources searched, with the date last searched"],
      ["8", "Methods", "Full electronic search strategy for at least one database"],
      ["9", "Methods", "Process for selecting sources of evidence"],
      ["10", "Methods", "Data charting process: forms, independence, duplication and confirming data with investigators"],
      ["11", "Methods", "All variables for which data were sought, and any assumptions or simplifications"],
      ["12", "Methods", "Critical appraisal of individual sources of evidence, if done, with the methods used (optional)"],
      ["13", "Methods", "Methods of handling and summarising the charted data"],
      ["14", "Results", "Number of sources screened, assessed and included, with reasons for exclusion, ideally in a flow diagram"],
      ["15", "Results", "Characteristics of each source of evidence, with citations"],
      ["16", "Results", "Critical appraisal of the included sources, if done (optional)"],
      ["17", "Results", "Relevant data charted from each source, related to the objectives"],
      ["18", "Results", "Summary or presentation of the charting results related to the objectives"],
      ["19", "Discussion", "Summary of the main results, including an overview of concepts, themes and types of evidence"],
      ["20", "Discussion", "Limitations of the scoping review process"],
      ["21", "Discussion", "General interpretation and implications related to the objectives, and next steps"],
      ["22", "Funding", "Sources of funding for the included sources and for the scoping review, and the role of funders"],
    ]),
  },
  {
    id: "prisma_p", name: "PRISMA-P", fullName: "PRISMA for systematic review Protocols (2015)",
    forDesigns: "Protocols for systematic reviews (for example before PROSPERO registration)",
    citation: "Moher D, Shamseer L, Clarke M, Ghersi D, Liberati A, Petticrew M, et al. Preferred reporting items for systematic review and meta-analysis protocols (PRISMA-P) 2015 statement. Syst Rev. 2015;4:1.",
    doi: "10.1186/2046-4053-4-1", url: "https://www.equator-network.org/reporting-guidelines/prisma-protocols/",
    items: items([
      ["1a", "Administrative information", "Identified as a protocol of a systematic review"],
      ["1b", "Administrative information", "If an update of a previous review, identified as such"],
      ["2", "Administrative information", "Registry name and registration number, if registered"],
      ["3a", "Administrative information", "Names, affiliations and email addresses of authors, with a corresponding author"],
      ["3b", "Administrative information", "Contributions of each author, and the guarantor of the review"],
      ["4", "Administrative information", "How amendments to the protocol will be documented"],
      ["5a", "Administrative information", "Sources of financial or other support"],
      ["5b", "Administrative information", "Name of the funder or sponsor"],
      ["5c", "Administrative information", "Role of funders, sponsors or institutions in developing the protocol"],
      ["6", "Introduction", "Rationale in the context of what is already known"],
      ["7", "Introduction", "Explicit question, with participants, interventions, comparators and outcomes (PICO)"],
      ["8", "Methods", "Eligibility criteria: study and report characteristics such as design, setting, time frame and language"],
      ["9", "Methods", "All intended information sources, with planned dates of coverage"],
      ["10", "Methods", "Draft search strategy for at least one database, with planned limits, so it could be repeated"],
      ["11a", "Methods", "How records and data will be managed through the review"],
      ["11b", "Methods", "Selection process at each phase: screening, eligibility and inclusion"],
      ["11c", "Methods", "Data collection process: piloted forms, independent or in duplicate, confirming data with investigators"],
      ["12", "Methods", "All variables for which data will be sought, and any pre-planned assumptions"],
      ["13", "Methods", "All outcomes for which data will be sought, with prioritisation of main and additional outcomes"],
      ["14", "Methods", "Planned methods for assessing risk of bias of individual studies, and how it will be used in the synthesis"],
      ["15a", "Methods", "Criteria for when study data will be synthesised quantitatively"],
      ["15b", "Methods", "If appropriate, planned summary measures, methods of combining data and heterogeneity checks"],
      ["15c", "Methods", "Any proposed additional analyses, such as sensitivity or subgroup analyses or meta-regression"],
      ["15d", "Methods", "If quantitative synthesis is not appropriate, the type of summary planned"],
      ["16", "Methods", "Any planned assessment of meta-bias, such as publication bias or selective reporting"],
      ["17", "Methods", "How the strength of the body of evidence will be assessed, for example with GRADE"],
    ]),
  },
  {
    id: "stard", name: "STARD", fullName: "Standards for Reporting Diagnostic accuracy studies (2015)",
    forDesigns: "Diagnostic accuracy studies",
    citation: "Bossuyt PM, Reitsma JB, Bruns DE, Gatsonis CA, Glasziou PP, Irwig L, et al. STARD 2015: an updated list of essential items for reporting diagnostic accuracy studies. BMJ. 2015;351:h5527.",
    doi: "10.1136/bmj.h5527", url: "https://www.equator-network.org/reporting-guidelines/stard/",
    items: items([
      ["1", "Title or abstract", "Identified as a diagnostic accuracy study, with at least one accuracy measure"],
      ["2", "Abstract", "Structured summary of design, methods, results and conclusions"],
      ["3", "Introduction", "Scientific and clinical background, including intended use and role of the index test"],
      ["4", "Introduction", "Study objectives and hypotheses"],
      ["5", "Methods", "Whether data collection was planned before (prospective) or after (retrospective) the tests"],
      ["6", "Methods", "Eligibility criteria"],
      ["7", "Methods", "On what basis potentially eligible participants were identified"],
      ["8", "Methods", "Where and when potentially eligible participants were identified"],
      ["9", "Methods", "Whether participants formed a consecutive, random or convenience series"],
      ["10a", "Methods", "Index test, in enough detail to replicate"],
      ["10b", "Methods", "Reference standard, in enough detail to replicate"],
      ["11", "Methods", "Rationale for choosing the reference standard"],
      ["12a", "Methods", "Definition and rationale for index test positivity cut-offs, prespecified or exploratory"],
      ["12b", "Methods", "Definition and rationale for reference standard positivity cut-offs"],
      ["13a", "Methods", "Whether index test readers knew clinical information and reference standard results"],
      ["13b", "Methods", "Whether reference standard assessors knew clinical information and index test results"],
      ["14", "Methods", "Methods for estimating or comparing diagnostic accuracy"],
      ["15", "Methods", "How indeterminate results were handled"],
      ["16", "Methods", "How missing data on the index test and reference standard were handled"],
      ["17", "Methods", "Analyses of variability in accuracy, prespecified or exploratory"],
      ["18", "Methods", "Intended sample size and how it was determined"],
      ["19", "Results", "Flow of participants, using a diagram"],
      ["20", "Results", "Baseline demographic and clinical characteristics"],
      ["21a", "Results", "Distribution of severity of disease in those with the target condition"],
      ["21b", "Results", "Distribution of alternative diagnoses in those without the target condition"],
      ["22", "Results", "Time interval and any clinical interventions between index test and reference standard"],
      ["23", "Results", "Cross tabulation of index test results by reference standard results"],
      ["24", "Results", "Estimates of diagnostic accuracy and their precision"],
      ["25", "Results", "Any adverse events from the index test or reference standard"],
      ["26", "Discussion", "Limitations, including sources of bias, uncertainty and generalisability"],
      ["27", "Discussion", "Implications for practice, including intended use and clinical role of the index test"],
      ["28", "Other information", "Registration number and name of registry"],
      ["29", "Other information", "Where the full study protocol can be accessed"],
      ["30", "Other information", "Sources of funding and other support, and role of funders"],
    ]),
  },
  {
    id: "care", name: "CARE", fullName: "CAse REport guidelines",
    forDesigns: "Case reports",
    citation: "Gagnier JJ, Kienle G, Altman DG, Moher D, Sox H, Riley D; CARE Group. The CARE guidelines: consensus-based clinical case reporting guideline development. Glob Adv Health Med. 2013;2(5):38-43.",
    doi: "10.7453/gahmj.2013.008", url: "https://www.equator-network.org/reporting-guidelines/care/",
    items: items([
      ["1", "Title", "The words \"case report\" with the area of focus"],
      ["2", "Keywords", "Two to five keywords"],
      ["3", "Abstract", "Introduction, case presentation, conclusions and take-away lessons"],
      ["4", "Introduction", "Brief background and why the case is unique, with references"],
      ["5", "Patient information", "De-identified demographics, main concerns, history and relevant past interventions"],
      ["6", "Clinical findings", "Relevant physical examination findings"],
      ["7", "Timeline", "Key dates and times, as a table or figure"],
      ["8", "Diagnostic assessment", "Diagnostic methods, challenges, reasoning and prognosis"],
      ["9", "Therapeutic intervention", "Types, administration and changes of interventions, with rationale"],
      ["10", "Follow-up and outcomes", "Clinician and patient assessed outcomes, adherence and adverse events"],
      ["11", "Discussion", "Strengths and limitations, relevant literature, rationale for conclusions and take-away lessons"],
      ["12", "Patient perspective", "The patient's perspective, when appropriate"],
      ["13", "Informed consent", "Whether the patient gave informed consent"],
    ]),
  },
];

export const getChecklist = (id: string): Checklist | undefined => CHECKLISTS.find((c) => c.id === id);
/** The checklists to offer a project: all current ones, plus any superseded one the project already has marks for. */
export const checklistsFor = (started: Set<string>): Checklist[] => CHECKLISTS.filter((c) => !c.supersededBy || started.has(c.id));

export type ItemStatus = "reported" | "not_applicable" | "missing" | "unsure";
export const STATUS_LABEL: Record<ItemStatus, string> = { reported: "Reported", not_applicable: "Not applicable", missing: "Not yet reported", unsure: "Unsure" };
export const isItemStatus = (s: unknown): s is ItemStatus => typeof s === "string" && s in STATUS_LABEL;

/**
 * Which guideline usually fits a study, from the free-text study design in the protocol. A suggestion only: the researcher chooses.
 * Order matters: a "systematic review of randomised trials" is a systematic review.
 */
export function suggestChecklist(design: string | null | undefined): ChecklistId | null {
  const d = (design ?? "").toLowerCase();
  if (!d.trim()) return null;
  if (/scoping review|evidence map|mapping review/.test(d)) return "prisma_scr";
  if (/systematic review|meta-?analys/.test(d)) return "prisma";
  if (/case report|case series of one|single case/.test(d)) return "care";
  if (/diagnostic|accuracy|sensitivity and specificity|screening test/.test(d)) return "stard";
  if (/random|\brct\b|controlled trial|clinical trial/.test(d)) return "consort";
  if (/cohort|case[- ]control|cross[- ]sectional|observational|prevalence|survey|registry/.test(d)) return "strobe";
  return null;
}

/** Counts per status for one checklist. Counts only: there is no score. */
export function tally(checklist: Checklist, marks: Map<string, ItemStatus>): Record<ItemStatus, number> {
  const out: Record<ItemStatus, number> = { reported: 0, not_applicable: 0, missing: 0, unsure: 0 };
  for (const it of checklist.items) out[marks.get(it.key) ?? "missing"]++;
  return out;
}

/** The checklist with the researcher's marks as CSV, for a journal submission or a supervisor. */
export function checklistCsv(checklist: Checklist, rows: Map<string, { status: ItemStatus; location: string; note: string }>): string {
  // Every field quoted; formula-like text (the researcher's notes) is neutralised so the file is safe to open in a spreadsheet.
  const q = (s: string) => `"${formulaSafe(s).replace(/"/g, '""')}"`;
  const lines = [["Item", "Section", "Topic", "Status", "Where reported", "Note"].map(q).join(",")];
  for (const it of checklist.items) {
    const r = rows.get(it.key);
    lines.push([it.key, it.section, it.topic, STATUS_LABEL[r?.status ?? "missing"], r?.location ?? "", r?.note ?? ""].map(q).join(","));
  }
  lines.push("", q(`${checklist.name} items are numbered as in: ${checklist.citation} https://doi.org/${checklist.doi}`));
  return lines.join("\r\n") + "\r\n";
}
