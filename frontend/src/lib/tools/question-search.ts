// Finding tools for a study question typed in plain words, with no AI: "compare retinopathy prevalence between two clinics" names no
// tool, so the word-by-word search finds nothing. Here the question is read for what it is about (a proportion, a comparison between
// groups, a sample size, an association, ...) and each tool says which of those it answers. Tools are ranked by how much of the
// question they cover. Pure and small, so the directory can run it in the browser as people type.

/** What a study question can be about, and the plain words that say so. Matched on the lower-cased question with single spaces. */
export const CONCEPTS: { id: Concept; re: RegExp }[] = [
  { id: "prop", re: /\b(prevalence|proportions?|percentages?|percent|rates?|frequency|how common|how many have|yes or no|yes no|binary|uptake|coverage|positivity|burden)\b/ },
  { id: "mean", re: /\b(means?|average|scores?|levels?|continuous|measurements?|pressure|iop|hba1c|weight|height|bmi|acuity|thickness|concentration|duration|length of stay)\b/ },
  { id: "compare", re: /\b(compare|compared|comparing|comparison|between|versus|vs|differ|differs|different|difference|differences|compared with|compared to)\b/ },
  { id: "many", re: /\b(three|four|five|several|multiple|more than two|3|4|5) (groups|arms|clinics|hospitals|sites|wards|districts|regions|categories)\b/ },
  { id: "paired", re: /\b(before and after|before after|pre and post|pre post|baseline and|same (patients|participants|people|children|eyes)|paired|matched pairs|change from)\b/ },
  { id: "assoc", re: /\b(associat\w*|relationship|related to|risk factors?|factors|determinants?|predictors?|predict\w*|link\w*|influence\w*|effect of|impact of)\b/ },
  { id: "corr", re: /\b(correlat\w*|relationship between)\b/ },
  { id: "diag", re: /\b(sensitivity|specificity|diagnostic|accuracy of|screening test|predictive value|test performance|gold standard|reference standard)\b/ },
  { id: "size", re: /\b(sample size|how many (participants|patients|people|subjects|children|women|men|eyes|respondents)|participants (do i need|needed)|needed to recruit|to recruit|enrol\w*|power)\b/ },
  { id: "survival", re: /\b(survival|time to|hazard|kaplan|mortality over|time until)\b/ },
  { id: "cohort", re: /\b(cohort|incidence|follow up|followed up|exposed|unexposed|exposure)\b/ },
  { id: "casecontrol", re: /\b(case control|cases and controls|controls)\b/ },
  { id: "trial", re: /\b(trial|randomi[sz]ed|intervention|treatment|drug|therapy)\b/ },
  { id: "cluster", re: /\b(cluster\w*|villages|schools|communities|households)\b/ },
  { id: "odds", re: /\b(odds)\b/ },
  { id: "risk", re: /\b(relative risk|risk ratio|absolute risk|number needed to treat)\b/ },
  { id: "describe", re: /\b(describe|description|descriptive|summar\w*|distribution|characteristics)\b/ },
  { id: "estimate", re: /\b(estimate|estimating|precision|margin of error|confidence interval)\b/ },
  { id: "questionnaire", re: /\b(questionnaires?|survey|instruments?|interview guide|data collection form)\b/ },
  { id: "design", re: /\b(study design|which design|what design|design my study|type of study)\b/ },
  { id: "sampling", re: /\b(sampling|select participants|selecting participants|random sample|stratified)\b/ },
  { id: "literature", re: /\b(literature|papers|articles|published evidence|systematic search)\b/ },
  { id: "references", re: /\b(references|citations?|bibliography|cite)\b/ },
  { id: "consent", re: /\b(consent|ethics|ethical)\b/ },
  { id: "dropout", re: /\b(dropout|drop out|non ?response|loss to follow up|lost to follow up|attrition)\b/ },
  { id: "missing", re: /\b(missing data|missing values|incomplete data)\b/ },
  { id: "regression", re: /\b(regression|adjust\w*|confounders?|multivariable)\b/ },
  { id: "pvalue", re: /\b(p values?|significan\w*|confidence intervals?|interpret\w* (the |my )?results?)\b/ },
  { id: "protocol", re: /\b(protocol|proposal|ethics committee|irb)\b/ },
  { id: "question", re: /\b(research question|pico|peco|objectives)\b/ },
  { id: "writing", re: /\b(write up|writing|manuscript|paper|abstract|discussion section|introduction|publish\w*|journal)\b/ },
  { id: "reporting", re: /\b(reporting guidelines?|consort|strobe|prisma|stard|care checklist|checklist)\b/ },
];

export type Concept =
  | "prop" | "mean" | "compare" | "many" | "paired" | "assoc" | "corr" | "diag" | "size" | "survival" | "cohort" | "casecontrol" | "trial"
  | "cluster" | "odds" | "risk" | "describe" | "estimate" | "questionnaire" | "design" | "sampling" | "literature" | "references"
  | "consent" | "dropout" | "missing" | "regression" | "pvalue" | "protocol" | "question" | "writing" | "reporting";

type Weights = Partial<Record<Concept, number>>;

/**
 * What each tool answers. A positive weight is how well the tool fits that part of a question; a negative one, that it answers a
 * different question (a single-group estimate when the question compares groups). Tools not listed are found by their words only.
 */
export const TOOL_CONCEPTS: Record<string, Weights> = {
  // Sample size and power: fit a question about planning, and the outcome type.
  "sample-size-calculator": { size: 4, prop: 3, estimate: 2, describe: 1, compare: -3 },
  "sample-size-proportion": { size: 4, prop: 3, estimate: 2, describe: 1, compare: -3 },
  "sample-size-mean": { size: 4, mean: 3, estimate: 2, compare: -3 },
  "sample-size-diagnostic-accuracy": { size: 4, diag: 5 },
  "sample-size-two-proportions": { size: 4, prop: 3, compare: 3, trial: 2, many: -2 },
  "sample-size-two-means": { size: 4, mean: 3, compare: 3, trial: 2, many: -2 },
  "sample-size-paired-means": { size: 4, mean: 2, paired: 5 },
  "sample-size-pre-post": { size: 4, mean: 2, paired: 2, compare: 2, trial: 2, regression: 1 },
  "sample-size-repeated-measures": { size: 4, mean: 2, paired: 2 },
  "sample-size-survival": { size: 4, survival: 5, compare: 1 },
  "sample-size-cluster-trial": { size: 4, cluster: 5, trial: 2, compare: 1 },
  "sample-size-case-control": { size: 4, casecontrol: 5, odds: 2, assoc: 2 },
  "sample-size-matched-case-control": { size: 4, casecontrol: 4, odds: 1, assoc: 1 },
  "sample-size-cohort": { size: 4, cohort: 5, risk: 2, assoc: 2 },
  "statistical-power-calculator": { size: 3, compare: 2, prop: 1, mean: 1 },
  "statistical-power-two-means": { size: 3, mean: 3, compare: 3 },
  "statistical-power-two-proportions": { size: 3, prop: 3, compare: 3 },
  "design-effect": { cluster: 3, size: 1 },
  "nonresponse-adjustment": { dropout: 5, size: 1 },
  "study-sample-size-calculator": { size: 3 },
  // Analysis: fit a question about data, by outcome type and comparison.
  "descriptive-statistics": { describe: 4, mean: 2, estimate: 1, size: -3 },
  "confidence-interval-mean": { estimate: 4, mean: 3, pvalue: 3, compare: -2, size: -3 },
  "confidence-interval-proportion": { estimate: 4, prop: 3, pvalue: 3, compare: -2, size: -3 },
  "missing-data-summary": { missing: 5 },
  "two-sample-t-test": { mean: 3, compare: 3, size: -3, many: -3 },
  "paired-t-test": { mean: 2, paired: 5, size: -3 },
  "one-way-anova": { mean: 3, many: 5, compare: 2, size: -3 },
  "chi-square-test": { prop: 3, compare: 3, assoc: 2, many: 2, size: -3 },
  "fishers-exact-test": { prop: 2, compare: 2, assoc: 1, size: -3 },
  "pearson-correlation": { corr: 5, mean: 1, assoc: 1, size: -3 },
  "spearman-correlation": { corr: 5, assoc: 1, size: -3 },
  "simple-linear-regression": { regression: 3, mean: 2, assoc: 2, size: -3 },
  "simple-logistic-regression": { regression: 3, prop: 2, assoc: 3, odds: 2, size: -3 },
  "statistical-analysis-plan-generator": { compare: 1, assoc: 1 },
  // Epidemiology.
  "diagnostic-test-calculator": { diag: 5, size: -3 },
  "epidemiology-2x2-table": { prop: 2, compare: 2, assoc: 2, risk: 2, odds: 2, cohort: 1, casecontrol: 1, size: -3 },
  "odds-ratio-calculator": { odds: 5, assoc: 2, casecontrol: 3, prop: 1, size: -3 },
  "relative-risk-calculator": { risk: 5, cohort: 3, assoc: 2, prop: 1, trial: 1, size: -3 },
  "risk-difference-calculator": { risk: 4, trial: 2, prop: 1, compare: 1, size: -3 },
  "prevalence-calculator": { prop: 4, estimate: 2, describe: 1, compare: -2, size: -3 },
  "incidence-rate-calculator": { cohort: 4, survival: 1, size: -3 },
  // Design, data collection, literature, writing.
  "study-design-assistant": { design: 5 },
  "sampling-strategy-assistant": { sampling: 5, cluster: 1 },
  "questionnaire-builder": { questionnaire: 5 },
  "consent-ethics-template-builder": { consent: 5 },
  "literature-explorer": { literature: 5 },
  "reference-manager": { references: 5 },
  "citation-formatter": { references: 4, writing: 1 },
  "research-question-builder": { question: 5, design: 1, protocol: 1 },
  "protocol-builder": { protocol: 5, consent: 1, question: 1 },
  "academic-editor": { writing: 5, reporting: 3, references: 1 },
  "effect-size": { pvalue: 2, size: 1 },
  "one-sample-t-test": { mean: 2, pvalue: 1, size: -3 },
};

const normQ = (s: string) => ` ${s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[-_/]+/g, " ").replace(/[^a-z0-9%\s]+/g, " ").replace(/\s+/g, " ").trim()} `;

/** The parts of a study question that its words name. */
export function conceptsIn(question: string): Set<Concept> {
  const q = normQ(question);
  const out = new Set<Concept>();
  for (const c of CONCEPTS) if (c.re.test(q)) out.add(c.id);
  // "Two clinics", "two groups": a comparison, even without the word "compare".
  if (/\b(two|2) (groups|arms|clinics|hospitals|sites|wards|districts|populations|schools|regions)\b/.test(q)) out.add("compare");
  if (out.has("many")) out.add("compare");
  // "Correlation between age and acuity" relates two measures; it does not compare groups.
  if (out.has("corr") && !/\b(compare|comparing|versus|vs|groups)\b/.test(q)) out.delete("compare");
  return out;
}

/**
 * How well a tool fits a question, from the parts of the question it answers. A tool that covers more of the question ranks higher,
 * and a tool that answers a different kind of question (a single estimate when the question compares) scores lower. 0 is no fit.
 */
export function conceptScore(slug: string, concepts: Set<Concept>): number {
  const w = TOOL_CONCEPTS[slug];
  if (!w || concepts.size === 0) return 0;
  let total = 0, hits = 0;
  for (const c of concepts) {
    const v = w[c] ?? 0;
    total += v;
    if (v > 0) hits += 1;
  }
  if (hits === 0) return 0;
  // A question about a yes/no outcome (a proportion) is not answered by a tool for measurements (a mean), and the other way round.
  const props = (w.prop ?? 0) > 0, means = (w.mean ?? 0) > 0;
  if ((concepts.has("prop") && !concepts.has("mean") && means && !props) || (concepts.has("mean") && !concepts.has("prop") && props && !means)) total -= 4;
  if (total <= 0) return 0;
  // Covering two or more parts of the question (a proportion AND a comparison) is worth more than one strong part alone.
  return total + (hits >= 2 ? 2 * hits : 0);
}
