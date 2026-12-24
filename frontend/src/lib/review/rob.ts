// Risk-of-bias and quality tools for reviews: RoB 2, ROBINS-I, QUADAS-2 (domain judgements); the Newcastle-Ottawa Scale for cohort,
// case-control and (as adapted by Herzog et al.) cross-sectional studies (stars); and the JBI critical appraisal checklists and the CASP
// qualitative checklist (yes, no, unclear). The domain guidance and checklist questions below are short paraphrases to orient the
// assessor, not the tools' own wording: assessors should use each tool's own document. Pure, for tests.
//
// Sources: RoB 2, Sterne JAC et al. BMJ 2019;366:l4898. ROBINS-I, Sterne JAC et al. BMJ 2016;355:i4919. QUADAS-2, Whiting PF et al.
// Ann Intern Med 2011;155:529-36. Newcastle-Ottawa Scale, Wells GA et al., Ottawa Hospital Research Institute. The good, fair and poor
// thresholds for the Newcastle-Ottawa Scale are the ones reviews commonly report as the AHRQ standards. The cross-sectional adaptation
// and its very good, good, satisfactory and unsatisfactory bands: Herzog R et al. BMC Public Health 2013;13:154. JBI critical appraisal
// checklists: JBI Manual for Evidence Synthesis (prevalence: Munn Z et al. Int J Evid Based Healthc 2015;13:147-53). CASP qualitative
// checklist: Critical Appraisal Skills Programme (2018).

export type Tone = "low" | "some" | "high" | "critical" | "unclear";
export type Level = { id: string; label: string; tone: Tone };
export type Domain = { id: string; short: string; label: string; guide: string; applicability?: boolean };
export type StarOption = { id: string; label: string; stars: number };
export type StarItem = { id: string; domain: string; label: string; options: StarOption[] };

export type JudgementTool = { id: "rob2" | "robins_i" | "quadas2"; kind: "judgement"; name: string; use: string; levels: Level[]; domains: Domain[]; perOutcome: boolean };
export type StarTool = { id: "nos_cohort" | "nos_case_control" | "nos_cross_sectional"; kind: "stars"; name: string; use: string; levels: Level[]; domains: Domain[]; items: StarItem[]; perOutcome: false; maxStars: number };
export type ChecklistAnswer = { id: string; label: string; tone: Tone | null };
export type ChecklistTool = {
  id: "jbi_cross_sectional" | "jbi_prevalence" | "jbi_cohort" | "jbi_case_control" | "jbi_case_series" | "jbi_qualitative" | "casp_qualitative";
  kind: "checklist"; name: string; use: string; levels: Level[]; domains: Domain[]; answers: ChecklistAnswer[]; perOutcome: false;
};
export type Tool = JudgementTool | StarTool | ChecklistTool;
export type ToolId = Tool["id"];

const L = (id: string, label: string, tone: Tone): Level => ({ id, label, tone });

const ROB2: JudgementTool = {
  id: "rob2", kind: "judgement", name: "RoB 2", use: "Randomised trials, one result (outcome) at a time.", perOutcome: true,
  levels: [L("low", "Low risk", "low"), L("some", "Some concerns", "some"), L("high", "High risk", "high")],
  domains: [
    { id: "d1", short: "D1", label: "Randomisation process", guide: "Was the allocation sequence random and concealed until participants were assigned? Do baseline differences suggest a problem with randomisation?" },
    { id: "d2", short: "D2", label: "Deviations from intended interventions", guide: "Did participants, carers or those delivering care know the assigned intervention? Were there deviations because of the trial context, and was a suitable analysis used?" },
    { id: "d3", short: "D3", label: "Missing outcome data", guide: "Were outcome data available for nearly all participants? If not, could whether data are missing depend on their true value?" },
    { id: "d4", short: "D4", label: "Measurement of the outcome", guide: "Was the outcome measured in a suitable way, the same in each group? Did assessors know the intervention received, and could that have influenced the result?" },
    { id: "d5", short: "D5", label: "Selection of the reported result", guide: "Was the result analysed as planned before unblinded data were seen? Could it have been chosen from several outcome measurements or analyses?" },
  ],
};

const ROBINS_I: JudgementTool = {
  id: "robins_i", kind: "judgement", name: "ROBINS-I", use: "Non-randomised studies of interventions.", perOutcome: true,
  levels: [L("low", "Low", "low"), L("moderate", "Moderate", "some"), L("serious", "Serious", "high"), L("critical", "Critical", "critical"), L("ni", "No information", "unclear")],
  domains: [
    { id: "d1", short: "D1", label: "Confounding", guide: "Were the important confounders measured well and controlled for in the design or analysis?" },
    { id: "d2", short: "D2", label: "Selection of participants", guide: "Was selection into the study, or start of follow-up, related to both the intervention and the outcome?" },
    { id: "d3", short: "D3", label: "Classification of interventions", guide: "Were intervention groups clearly defined and recorded at the start, without knowledge of the outcome?" },
    { id: "d4", short: "D4", label: "Deviations from intended interventions", guide: "Were there deviations from the intended intervention beyond what usual practice would bring, and were they balanced between groups?" },
    { id: "d5", short: "D5", label: "Missing data", guide: "Were outcome, intervention or confounder data missing for some participants, and could that bias the result?" },
    { id: "d6", short: "D6", label: "Measurement of outcomes", guide: "Could the outcome measurement have been influenced by knowing the intervention received, or differ between groups?" },
    { id: "d7", short: "D7", label: "Selection of the reported result", guide: "Could the reported result have been chosen from several outcome measurements, analyses or subgroups?" },
  ],
};

const QUADAS2: JudgementTool = {
  id: "quadas2", kind: "judgement", name: "QUADAS-2", use: "Diagnostic accuracy studies.", perOutcome: false,
  levels: [L("low", "Low", "low"), L("high", "High", "high"), L("unclear", "Unclear", "unclear")],
  domains: [
    { id: "d1", short: "D1", label: "Patient selection", guide: "Was a consecutive or random sample enrolled? Was a case-control design avoided, and were inappropriate exclusions avoided?" },
    { id: "d2", short: "D2", label: "Index test", guide: "Was the index test interpreted without knowledge of the reference standard? Was any threshold pre-specified?" },
    { id: "d3", short: "D3", label: "Reference standard", guide: "Is the reference standard likely to classify the condition correctly, and was it interpreted without knowledge of the index test?" },
    { id: "d4", short: "D4", label: "Flow and timing", guide: "Was the interval between the tests appropriate? Did all patients get the same reference standard, and were all patients analysed?" },
    { id: "a1", short: "A1", label: "Applicability: patient selection", guide: "Do the included patients and setting match the review question?", applicability: true },
    { id: "a2", short: "A2", label: "Applicability: index test", guide: "Do the index test, its conduct or interpretation differ from the review question?", applicability: true },
    { id: "a3", short: "A3", label: "Applicability: reference standard", guide: "Does the target condition, as the reference standard defines it, match the review question?", applicability: true },
  ],
};

const star = (id: string, label: string, stars: number): StarOption => ({ id, label, stars });
const COMPARABILITY: StarItem[] = [
  { id: "c1", domain: "comparability", label: "Comparability: controls for the most important factor", options: [star("yes", "Yes", 1), star("no", "No", 0)] },
  { id: "c2", domain: "comparability", label: "Comparability: controls for any additional factor", options: [star("yes", "Yes", 1), star("no", "No", 0)] },
];
const NOS_LEVELS = [L("good", "Good", "low"), L("fair", "Fair", "some"), L("poor", "Poor", "high")];

const NOS_COHORT: StarTool = {
  id: "nos_cohort", kind: "stars", name: "Newcastle-Ottawa (cohort)", use: "Cohort studies. Up to 9 stars.", perOutcome: false, levels: NOS_LEVELS, maxStars: 9,
  domains: [
    { id: "selection", short: "S", label: "Selection (up to 4 stars)", guide: "" },
    { id: "comparability", short: "C", label: "Comparability (up to 2 stars)", guide: "" },
    { id: "outcome", short: "O", label: "Outcome (up to 3 stars)", guide: "" },
  ],
  items: [
    { id: "s1", domain: "selection", label: "Representativeness of the exposed cohort", options: [star("a", "Truly representative", 1), star("b", "Somewhat representative", 1), star("c", "Selected group", 0), star("d", "No description", 0)] },
    { id: "s2", domain: "selection", label: "Selection of the non-exposed cohort", options: [star("a", "From the same community as the exposed", 1), star("b", "From a different source", 0), star("c", "No description", 0)] },
    { id: "s3", domain: "selection", label: "Ascertainment of exposure", options: [star("a", "Secure record", 1), star("b", "Structured interview", 1), star("c", "Written self-report", 0), star("d", "No description", 0)] },
    { id: "s4", domain: "selection", label: "Outcome of interest not present at the start", options: [star("a", "Yes", 1), star("b", "No", 0)] },
    ...COMPARABILITY,
    { id: "o1", domain: "outcome", label: "Assessment of outcome", options: [star("a", "Independent blind assessment", 1), star("b", "Record linkage", 1), star("c", "Self-report", 0), star("d", "No description", 0)] },
    { id: "o2", domain: "outcome", label: "Follow-up long enough for outcomes to occur", options: [star("a", "Yes", 1), star("b", "No", 0)] },
    { id: "o3", domain: "outcome", label: "Adequacy of follow-up", options: [star("a", "Complete follow-up", 1), star("b", "Losses unlikely to introduce bias", 1), star("c", "Low follow-up, losses not described", 0), star("d", "No statement", 0)] },
  ],
};

const NOS_CASE_CONTROL: StarTool = {
  id: "nos_case_control", kind: "stars", name: "Newcastle-Ottawa (case-control)", use: "Case-control studies. Up to 9 stars.", perOutcome: false, levels: NOS_LEVELS, maxStars: 9,
  domains: [
    { id: "selection", short: "S", label: "Selection (up to 4 stars)", guide: "" },
    { id: "comparability", short: "C", label: "Comparability (up to 2 stars)", guide: "" },
    { id: "outcome", short: "E", label: "Exposure (up to 3 stars)", guide: "" },
  ],
  items: [
    { id: "s1", domain: "selection", label: "Is the case definition adequate?", options: [star("a", "Yes, with independent validation", 1), star("b", "Yes, by record linkage or self-report", 0), star("c", "No description", 0)] },
    { id: "s2", domain: "selection", label: "Representativeness of the cases", options: [star("a", "Consecutive or obviously representative series", 1), star("b", "Possible selection bias, or not stated", 0)] },
    { id: "s3", domain: "selection", label: "Selection of controls", options: [star("a", "Community controls", 1), star("b", "Hospital controls", 0), star("c", "No description", 0)] },
    { id: "s4", domain: "selection", label: "Definition of controls", options: [star("a", "No history of the disease (endpoint)", 1), star("b", "No description of source", 0)] },
    ...COMPARABILITY,
    { id: "o1", domain: "outcome", label: "Ascertainment of exposure", options: [star("a", "Secure record", 1), star("b", "Structured interview, blind to case or control status", 1), star("c", "Interview not blinded", 0), star("d", "Written self-report or medical record only", 0), star("e", "No description", 0)] },
    { id: "o2", domain: "outcome", label: "Same method of ascertainment for cases and controls", options: [star("a", "Yes", 1), star("b", "No", 0)] },
    { id: "o3", domain: "outcome", label: "Non-response rate", options: [star("a", "Same rate for both groups", 1), star("b", "Non-respondents described", 0), star("c", "Rates differ, not explained", 0)] },
  ],
};

const NOS_CROSS_SECTIONAL: StarTool = {
  id: "nos_cross_sectional", kind: "stars", name: "Newcastle-Ottawa (cross-sectional, Herzog)", use: "Cross-sectional studies. Up to 10 stars.", perOutcome: false, maxStars: 10,
  levels: [L("very_good", "Very good", "low"), L("good", "Good", "low"), L("satisfactory", "Satisfactory", "some"), L("unsatisfactory", "Unsatisfactory", "high")],
  domains: [
    { id: "selection", short: "S", label: "Selection (up to 5 stars)", guide: "" },
    { id: "comparability", short: "C", label: "Comparability (up to 2 stars)", guide: "" },
    { id: "outcome", short: "O", label: "Outcome (up to 3 stars)", guide: "" },
  ],
  items: [
    { id: "s1", domain: "selection", label: "Representativeness of the sample", options: [star("a", "Truly representative (all subjects or random sampling)", 1), star("b", "Somewhat representative (non-random sampling)", 1), star("c", "Selected group", 0), star("d", "No description of the sampling", 0)] },
    { id: "s2", domain: "selection", label: "Sample size", options: [star("a", "Justified and satisfactory", 1), star("b", "Not justified", 0)] },
    { id: "s3", domain: "selection", label: "Non-respondents", options: [star("a", "Respondents and non-respondents comparable, response rate satisfactory", 1), star("b", "Response rate or comparability unsatisfactory", 0), star("c", "No description", 0)] },
    { id: "s4", domain: "selection", label: "Ascertainment of the exposure (risk factor)", options: [star("a", "Validated measurement tool", 2), star("b", "Non-validated tool, but available or described", 1), star("c", "No description of the tool", 0)] },
    ...COMPARABILITY,
    { id: "o1", domain: "outcome", label: "Assessment of the outcome", options: [star("a", "Independent blind assessment", 2), star("b", "Record linkage", 2), star("c", "Self-report", 1), star("d", "No description", 0)] },
    { id: "o2", domain: "outcome", label: "Statistical test", options: [star("a", "Clearly described and appropriate, with confidence intervals and p values", 1), star("b", "Not appropriate, not described or incomplete", 0)] },
  ],
};

// ---- Checklists (JBI, CASP) ----

const JBI_ANSWERS: ChecklistAnswer[] = [{ id: "yes", label: "Yes", tone: "low" }, { id: "no", label: "No", tone: "high" }, { id: "unclear", label: "Unclear", tone: "unclear" }, { id: "na", label: "Not applicable", tone: null }];
const CASP_ANSWERS: ChecklistAnswer[] = [{ id: "yes", label: "Yes", tone: "low" }, { id: "no", label: "No", tone: "high" }, { id: "unclear", label: "Can't tell", tone: "unclear" }];
const APPRAISAL = [L("include", "Include", "low"), L("seek", "Seek further information", "unclear"), L("exclude", "Exclude", "high")];
const qs = (...labels: string[]): Domain[] => labels.map((label, i) => ({ id: `q${i + 1}`, short: `Q${i + 1}`, label, guide: "" }));
const checklist = (id: ChecklistTool["id"], name: string, use: string, domains: Domain[], answers = JBI_ANSWERS): ChecklistTool => ({ id, kind: "checklist", name, use, levels: APPRAISAL, domains, answers, perOutcome: false });

const CHECKLISTS: ChecklistTool[] = [
  checklist("jbi_cross_sectional", "JBI analytical cross-sectional", "Analytical cross-sectional studies. 8 questions.", qs(
    "Clear criteria for inclusion in the sample", "Study subjects and setting described in detail", "Exposure measured in a valid and reliable way",
    "Objective, standard criteria used to measure the condition", "Confounding factors identified", "Strategies to deal with confounding stated",
    "Outcomes measured in a valid and reliable way", "Appropriate statistical analysis")),
  checklist("jbi_prevalence", "JBI prevalence", "Prevalence studies. 9 questions.", qs(
    "Sample frame appropriate to the target population", "Participants sampled in an appropriate way", "Adequate sample size",
    "Subjects and setting described in detail", "Analysis covered enough of the identified sample", "Valid methods to identify the condition",
    "Condition measured in a standard, reliable way for all", "Appropriate statistical analysis", "Adequate response rate, or a low response managed appropriately")),
  checklist("jbi_cohort", "JBI cohort", "Cohort studies. 11 questions.", qs(
    "Groups similar and recruited from the same population", "Exposures measured similarly to assign exposed and unexposed", "Exposure measured in a valid and reliable way",
    "Confounding factors identified", "Strategies to deal with confounding stated", "Participants free of the outcome at the start",
    "Outcomes measured in a valid and reliable way", "Follow-up time reported and long enough", "Follow-up complete, or losses described and explored",
    "Strategies to address incomplete follow-up used", "Appropriate statistical analysis")),
  checklist("jbi_case_control", "JBI case-control", "Case-control studies. 10 questions.", qs(
    "Groups comparable apart from the disease", "Cases and controls matched appropriately", "Same criteria used to identify cases and controls",
    "Exposure measured in a standard, valid and reliable way", "Exposure measured the same way for cases and controls", "Confounding factors identified",
    "Strategies to deal with confounding stated", "Outcomes assessed in a standard, valid and reliable way", "Exposure period long enough to be meaningful",
    "Appropriate statistical analysis")),
  checklist("jbi_case_series", "JBI case series", "Case series. 10 questions.", qs(
    "Clear criteria for inclusion", "Condition measured in a standard, reliable way for all", "Valid methods to identify the condition",
    "Consecutive inclusion of participants", "Complete inclusion of participants", "Clear reporting of demographics",
    "Clear reporting of clinical information", "Outcomes or follow-up results clearly reported", "Clear reporting of the sites' or clinics' demographic information",
    "Appropriate statistical analysis")),
  checklist("jbi_qualitative", "JBI qualitative", "Qualitative research. 10 questions.", qs(
    "Philosophical perspective fits the methodology", "Methodology fits the research question", "Methodology fits the data collection methods",
    "Methodology fits the analysis of the data", "Methodology fits the interpretation of results", "Researcher located culturally or theoretically",
    "Influence of the researcher on the research addressed", "Participants and their voices adequately represented", "Ethical by current criteria, with ethical approval",
    "Conclusions flow from the analysis and interpretation")),
  checklist("casp_qualitative", "CASP qualitative", "Qualitative research. 10 questions.", qs(
    "Clear statement of the aims", "Qualitative methodology appropriate", "Research design appropriate to the aims",
    "Recruitment strategy appropriate to the aims", "Data collected in a way that addressed the research issue", "Relationship between researcher and participants considered",
    "Ethical issues taken into consideration", "Data analysis sufficiently rigorous", "Clear statement of findings", "Research valuable"), CASP_ANSWERS),
];

export const TOOLS: readonly Tool[] = [ROB2, ROBINS_I, QUADAS2, NOS_COHORT, NOS_CASE_CONTROL, NOS_CROSS_SECTIONAL, ...CHECKLISTS];
export const toolById = (id: string): Tool | undefined => TOOLS.find((t) => t.id === id);

/** The tool a protocol's risk-of-bias field names, if any. */
export function toolFromProtocol(text: string | null | undefined): ToolId | null {
  const t = (text ?? "").toLowerCase();
  if (/rob ?2|risk of bias 2|rob 2\.0/.test(t)) return "rob2";
  if (/robins/.test(t)) return "robins_i";
  if (/quadas/.test(t)) return "quadas2";
  if (/newcastle|\bnos\b/.test(t)) return /case[- ]control/.test(t) ? "nos_case_control" : /cross[- ]sectional/.test(t) ? "nos_cross_sectional" : "nos_cohort";
  if (/\bjbi\b|joanna briggs/.test(t)) {
    if (/prevalence/.test(t)) return "jbi_prevalence";
    if (/cohort/.test(t)) return "jbi_cohort";
    if (/case[- ]control/.test(t)) return "jbi_case_control";
    if (/case series/.test(t)) return "jbi_case_series";
    if (/qualitative/.test(t)) return "jbi_qualitative";
    if (/cross[- ]sectional/.test(t)) return "jbi_cross_sectional";
    return null;
  }
  if (/\bcasp\b/.test(t)) return /qualitative/.test(t) || !/cohort|case[- ]control|trial|systematic|diagnostic/.test(t) ? "casp_qualitative" : null;
  return null;
}

// ---- Judgements ----

export type DomainAnswer = { level: string; support: string };
export type Answers = Record<string, DomainAnswer>;
/** For a star tool: item id -> option id. */
export type StarAnswers = Record<string, string>;

const SEVERITY: Record<string, number> = { low: 0, moderate: 1, some: 1, ni: 1.5, unclear: 1.5, serious: 2, high: 2, critical: 3 };

/**
 * The overall judgement each tool's guidance suggests from the domain judgements, or null until every (bias) domain is judged.
 * RoB 2: high if any domain is high, some concerns if any has some concerns, otherwise low (several domains with some concerns may
 * still justify high: that is the assessor's call). ROBINS-I: critical if any is critical, serious if any is serious, no information
 * if any has no information, moderate if any is moderate, otherwise low. QUADAS-2 (risk of bias domains only): high if any is high,
 * unclear if any is unclear, otherwise low.
 */
export function suggestedOverall(tool: JudgementTool, answers: Answers): string | null {
  const bias = tool.domains.filter((d) => !d.applicability);
  const levels = bias.map((d) => answers[d.id]?.level).filter((l): l is string => !!l && tool.levels.some((x) => x.id === l));
  if (levels.length < bias.length) return null;
  if (tool.id === "robins_i") {
    for (const l of ["critical", "serious", "ni", "moderate"]) if (levels.includes(l)) return l;
    return "low";
  }
  return levels.reduce((w, l) => (SEVERITY[l] > SEVERITY[w] ? l : w), "low");
}

/** QUADAS-2's applicability concern overall: high if any is high, unclear if any is unclear, low when all are low; null until all are judged. */
export function applicabilityOverall(tool: JudgementTool, answers: Answers): string | null {
  const app = tool.domains.filter((d) => d.applicability);
  if (!app.length) return null;
  const levels = app.map((d) => answers[d.id]?.level).filter(Boolean) as string[];
  if (levels.length < app.length) return null;
  return levels.includes("high") ? "high" : levels.includes("unclear") ? "unclear" : "low";
}

/** Stars per domain and in total for a Newcastle-Ottawa assessment. Items not answered give no stars. */
export function starCounts(tool: StarTool, answers: StarAnswers): { byDomain: Record<string, number>; total: number; answered: number } {
  const byDomain: Record<string, number> = Object.fromEntries(tool.domains.map((d) => [d.id, 0]));
  let answered = 0;
  for (const item of tool.items) {
    const o = item.options.find((x) => x.id === answers[item.id]);
    if (!o) continue;
    answered++;
    byDomain[item.domain] += o.stars;
  }
  return { byDomain, total: Object.values(byDomain).reduce((a, b) => a + b, 0), answered };
}

/**
 * Good, fair or poor from the stars, by the thresholds reviews usually report: good with 3 or 4 selection stars, 1 or 2 comparability
 * and 2 or 3 outcome (exposure) stars; fair with 2 selection stars and the same for the others; poor with 0 or 1 selection, 0
 * comparability or 0 or 1 outcome (exposure) stars. Null until every item is answered.
 */
export function nosRating(tool: StarTool, answers: StarAnswers): string | null {
  const c = starCounts(tool, answers);
  if (c.answered < tool.items.length) return null;
  // Herzog et al.'s cross-sectional bands: very good 9-10, good 7-8, satisfactory 5-6, unsatisfactory 0-4.
  if (tool.id === "nos_cross_sectional") return c.total >= 9 ? "very_good" : c.total >= 7 ? "good" : c.total >= 5 ? "satisfactory" : "unsatisfactory";
  const s = c.byDomain.selection, cmp = c.byDomain.comparability, o = c.byDomain.outcome;
  if (s <= 1 || cmp === 0 || o <= 1) return "poor";
  return s >= 3 ? "good" : "fair";
}

/**
 * A Newcastle-Ottawa domain's colour on the plots, by the same thresholds. The cross-sectional adaptation has no per-domain bands, so
 * its colours only show how many of a domain's stars a study has: most of them, some, or one or none.
 */
export function nosDomainTone(domain: string, stars: number, toolId: StarTool["id"] = "nos_cohort"): Tone {
  if (toolId === "nos_cross_sectional") {
    if (domain === "selection") return stars >= 4 ? "low" : stars >= 2 ? "some" : "high";
    if (domain === "comparability") return stars >= 1 ? "low" : "high";
    return stars >= 2 ? "low" : stars === 1 ? "some" : "high";
  }
  if (domain === "selection") return stars >= 3 ? "low" : stars === 2 ? "some" : "high";
  if (domain === "comparability") return stars >= 1 ? "low" : "high";
  return stars >= 2 ? "low" : "high";
}

/** Cleans a judgement tool's answers from the browser: known domains and levels only, support text trimmed. */
export function cleanAnswers(tool: JudgementTool, raw: unknown): Answers {
  const o = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const out: Answers = {};
  for (const d of tool.domains) {
    const a = (o[d.id] ?? {}) as Record<string, unknown>;
    const level = typeof a.level === "string" && tool.levels.some((l) => l.id === a.level) ? a.level : "";
    const support = String(a.support ?? "").trim().slice(0, 2000);
    if (level || support) out[d.id] = { level, support };
  }
  return out;
}

/** Cleans a checklist's answers: known questions and answers only. */
export function cleanChecklistAnswers(tool: ChecklistTool, raw: unknown): StarAnswers {
  const o = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const out: StarAnswers = {};
  for (const d of tool.domains) {
    const v = o[d.id];
    if (typeof v === "string" && tool.answers.some((x) => x.id === v)) out[d.id] = v;
  }
  return out;
}

/** How a checklist was answered: counts of each answer and how many questions are answered. */
export function checklistCounts(tool: ChecklistTool, answers: StarAnswers): { byAnswer: Record<string, number>; answered: number } {
  const byAnswer: Record<string, number> = Object.fromEntries(tool.answers.map((a) => [a.id, 0]));
  let answered = 0;
  for (const d of tool.domains) { const a = answers[d.id]; if (a) { byAnswer[a]++; answered++; } }
  return { byAnswer, answered };
}

/** Cleans any tool's answers from the browser. */
export function cleanToolAnswers(tool: Tool, raw: unknown): Answers | StarAnswers {
  return tool.kind === "stars" ? cleanStarAnswers(tool, raw) : tool.kind === "checklist" ? cleanChecklistAnswers(tool, raw) : cleanAnswers(tool, raw);
}

/** The overall judgement a tool suggests, or null. Checklists suggest none: whether to include a study is the appraiser's call. */
export function suggestedFor(tool: Tool, raw: unknown): string | null {
  if (tool.kind === "stars") return nosRating(tool, cleanStarAnswers(tool, raw));
  if (tool.kind === "checklist") return null;
  return suggestedOverall(tool, cleanAnswers(tool, raw));
}

/** Cleans a star tool's answers: known items and options only. */
export function cleanStarAnswers(tool: StarTool, raw: unknown): StarAnswers {
  const o = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const out: StarAnswers = {};
  for (const item of tool.items) {
    const v = o[item.id];
    if (typeof v === "string" && item.options.some((x) => x.id === v)) out[item.id] = v;
  }
  return out;
}

export const levelOf = (tool: Tool, id: string | null | undefined): Level | undefined => tool.levels.find((l) => l.id === id);

// ---- Plots ----

export type PlotRow = { label: string; cells: { tone: Tone | null; text: string }[]; overall: { tone: Tone | null; text: string } };

const TONE_FILL: Record<Tone, string> = { low: "#2e9e5b", some: "#f2b33d", high: "#d64541", critical: "#7a1f1f", unclear: "#8a94a6" };
const TONE_SYMBOL: Record<Tone, string> = { low: "+", some: "-", high: "x", critical: "!", unclear: "?" };
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const FONT = `font-family="Arial, Helvetica, sans-serif"`;

/** Rows for the plots: one per assessment, in the order given. */
export function plotRows(tool: Tool, assessments: readonly { label: string; answers: unknown; overall: string | null }[]): PlotRow[] {
  return assessments.map((a) => {
    if (tool.kind === "checklist") {
      const ans = cleanChecklistAnswers(tool, a.answers);
      const o = levelOf(tool, a.overall);
      return {
        label: a.label,
        cells: tool.domains.map((d) => { const x = tool.answers.find((y) => y.id === ans[d.id]); return { tone: x?.tone ?? null, text: x?.label ?? "" }; }),
        overall: { tone: o?.tone ?? null, text: o?.label ?? "" },
      };
    }
    if (tool.kind === "stars") {
      const ans = cleanStarAnswers(tool, a.answers);
      const c = starCounts(tool, ans);
      const rating = a.overall ?? nosRating(tool, ans);
      return {
        label: a.label,
        cells: tool.domains.map((d) => ({ tone: c.answered ? nosDomainTone(d.id, c.byDomain[d.id], tool.id) : null, text: String(c.byDomain[d.id]) })),
        overall: { tone: levelOf(tool, rating)?.tone ?? null, text: levelOf(tool, rating)?.label ?? "" },
      };
    }
    const ans = cleanAnswers(tool, a.answers);
    const overall = a.overall ?? suggestedOverall(tool, ans);
    return {
      label: a.label,
      cells: tool.domains.map((d) => { const l = levelOf(tool, ans[d.id]?.level); return { tone: l?.tone ?? null, text: l?.label ?? "" }; }),
      overall: { tone: levelOf(tool, overall)?.tone ?? null, text: levelOf(tool, overall)?.label ?? "" },
    };
  });
}

/** The traffic-light plot as SVG: one row per study, one circle per domain and the overall judgement, with a key. */
export function trafficLightSvg(tool: Tool, rows: readonly PlotRow[]): string {
  const labelW = Math.min(260, Math.max(120, ...rows.map((r) => r.label.length * 6.6 + 16)));
  const col = 46, rowH = 30, top = 44, cols = tool.domains.length + 1;
  const width = Math.ceil(labelW + cols * col + 16);
  const keyLines = tool.domains.map((d) => `${d.short}: ${d.label}`);
  const levelKey = (tool.kind === "checklist" ? tool.answers.filter((a) => a.tone) as { label: string; tone: Tone }[] : tool.levels).map((l) => `${TONE_SYMBOL[l.tone]} ${l.label}`).join("    ");
  const height = top + rows.length * rowH + 24 + (keyLines.length + 2) * 16;
  const out: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" ${FONT} font-size="12">`, `<rect width="100%" height="100%" fill="#ffffff"/>`];
  [...tool.domains.map((d) => d.short), "Overall"].forEach((h, i) => out.push(`<text x="${labelW + i * col + col / 2}" y="${top - 14}" text-anchor="middle" font-weight="bold" fill="#1f2a44">${esc(h)}</text>`));
  rows.forEach((r, ri) => {
    const y = top + ri * rowH + rowH / 2;
    out.push(`<text x="8" y="${y + 4}" fill="#1f2a44">${esc(r.label.length > 38 ? `${r.label.slice(0, 37)}…` : r.label)}</text>`);
    [...r.cells, r.overall].forEach((c, ci) => {
      const cx = labelW + ci * col + col / 2;
      if (!c.tone) { out.push(`<circle cx="${cx}" cy="${y}" r="10" fill="none" stroke="#c5cad3" stroke-dasharray="3 2"/>`); return; }
      out.push(`<circle cx="${cx}" cy="${y}" r="11" fill="${TONE_FILL[c.tone]}"/>`);
      const sym = tool.kind === "stars" && ci < r.cells.length ? c.text : TONE_SYMBOL[c.tone];
      out.push(`<text x="${cx}" y="${y + 4}" text-anchor="middle" font-weight="bold" fill="#ffffff">${esc(sym)}</text>`);
    });
  });
  let ky = top + rows.length * rowH + 24;
  for (const k of keyLines) { out.push(`<text x="8" y="${ky}" fill="#3b4660">${esc(k)}</text>`); ky += 16; }
  const footer = tool.kind === "stars" ? `Circles show stars per domain. Overall: ${tool.levels.map((l) => l.label).join(", ")}.`
    : tool.kind === "checklist" ? `Answers: ${levelKey}. Overall: ${tool.levels.map((l) => l.label).join(", ")}.` : `Judgement: ${levelKey}`;
  out.push(`<text x="8" y="${ky + 4}" fill="#3b4660">${esc(footer)}</text>`);
  out.push("</svg>");
  return out.join("");
}

/** The summary plot as SVG: for each domain and overall, the share of studies at each level, as one stacked bar. */
export function summarySvg(tool: Tool, rows: readonly PlotRow[]): string {
  const labelW = 250, barW = 360, rowH = 28, top = 16;
  const bars = [...tool.domains.map((d, i) => ({ label: `${d.short} ${d.label}`, cells: rows.map((r) => r.cells[i]) })), { label: "Overall", cells: rows.map((r) => r.overall) }];
  const tones: Tone[] = ["low", "some", "high", "critical", "unclear"];
  const toneLabel = (t: Tone) => (tool.kind === "stars" ? tool.levels.filter((l) => l.tone === t).map((l) => l.label).join(" / ") || { low: "Most stars", some: "Some stars", high: "Few stars", critical: "", unclear: "" }[t]
    : tool.kind === "checklist" ? [...tool.answers.filter((a) => a.tone === t).map((a) => a.label), ...tool.levels.filter((l) => l.tone === t).map((l) => l.label)].join(" / ")
    : tool.levels.filter((l) => l.tone === t).map((l) => l.label).join(" / "));
  const used = tones.filter((t) => rows.length && bars.some((b) => b.cells.some((c) => c.tone === t)));
  const width = labelW + barW + 24, height = top + bars.length * rowH + 60;
  const out: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" ${FONT} font-size="12">`, `<rect width="100%" height="100%" fill="#ffffff"/>`];
  bars.forEach((b, i) => {
    const y = top + i * rowH;
    out.push(`<text x="8" y="${y + 17}" fill="#1f2a44"${b.label === "Overall" ? ` font-weight="bold"` : ""}>${esc(b.label.length > 40 ? `${b.label.slice(0, 39)}…` : b.label)}</text>`);
    const judged = b.cells.filter((c) => c.tone);
    let x = labelW;
    if (!judged.length) { out.push(`<rect x="${x}" y="${y + 4}" width="${barW}" height="18" fill="#eef0f4"/>`); return; }
    for (const t of tones) {
      const n = judged.filter((c) => c.tone === t).length;
      if (!n) continue;
      const w = (barW * n) / judged.length;
      out.push(`<rect x="${x.toFixed(2)}" y="${y + 4}" width="${w.toFixed(2)}" height="18" fill="${TONE_FILL[t]}"/>`);
      x += w;
    }
  });
  const ay = top + bars.length * rowH + 4;
  [0, 25, 50, 75, 100].forEach((p) => out.push(`<text x="${labelW + (barW * p) / 100}" y="${ay + 12}" text-anchor="middle" fill="#3b4660" font-size="11">${p}%</text>`));
  let lx = labelW;
  for (const t of used) {
    const text = toneLabel(t);
    out.push(`<rect x="${lx}" y="${ay + 24}" width="12" height="12" fill="${TONE_FILL[t]}"/><text x="${lx + 16}" y="${ay + 34}" fill="#3b4660">${esc(text)}</text>`);
    lx += 28 + text.length * 6.5;
  }
  out.push(`<text x="8" y="${ay + 34}" fill="#3b4660">Studies: ${rows.length}</text>`);
  out.push("</svg>");
  return out.join("");
}
