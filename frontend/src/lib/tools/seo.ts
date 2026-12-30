import type { ClipSource } from "@/components/marketing/home/clip";
import { CLIPS } from "@/lib/clips";
import type { FeaturePoint, StudyPlace } from "@/lib/features/pages";
import { CALCULATORS } from "./registry";
import { internalSlugFor, publicSlugFor } from "./aliases";

// Search-friendly landing content for the calculators people look for most. Everything here is plain text that appears on
// the page and in structured data, so it stays factual: no claim about a result that the calculator does not produce.
// Pages that have no entry here still get a full page (title, description, formula, assumptions, references).

export type Faq = { q: string; a: string };

/**
 * A calculation worked through by hand, for people who search for the formula ("relative risk formula"). Every figure
 * must be what the calculator gives: a test runs the calculator with `inputs` and checks that each string in `check`
 * appears in its result, so an example cannot drift from the calculator.
 */
export type WorkedExample = {
  /** Section heading, for example "Relative risk formula: worked example". */
  title: string;
  /** The formula itself in plain text, shown in a box. */
  formula: string;
  /** The situation and the data. */
  setup: string;
  /** One line per step of the calculation. */
  steps: string[];
  /** How to report the result. */
  result: string;
  /** Calculator inputs, by field id, that reproduce the example. Fields left out keep their defaults. */
  inputs: Record<string, string>;
  /** Text that must appear in the calculator's result for those inputs. */
  check: string[];
};

/** For a tool whose work goes on inside a ToProt project: what to do once it is finished, and where it fits in a study. */
export type ToolInStudy = {
  /** One line right under the tool, with a link down to what comes after it. */
  pointer: string;
  /** What the tool does. Each point is a drawing with one sentence, drawn by `id` (components/marketing/features/questionnaire-builder). */
  does: (FeaturePoint & { id: string })[];
  after: {
    title: string;
    lead: string;
    steps: (FeaturePoint & { link?: { label: string; href: string } })[];
    /** Which plans allow it. The limits themselves are on the pricing page, because they can change. */
    plans: string;
    clip: ClipSource;
  };
  place: StudyPlace;
};

export type SeoPage = {
  /** Public address: /tools/<slug>. */
  slug: string;
  /** Internal calculator slug that runs on the page. */
  tool: string;
  /** Page title before the site template adds " | ToProt". */
  title: string;
  /** Meta description, 160 characters at most. */
  description: string;
  h1: string;
  lead: string;
  whenToUse: string[];
  steps: string[];
  interpret: string[];
  /** Other calculators to link to, by internal or public slug. */
  alsoTools: string[];
  faqs: Faq[];
  /** Guide slugs. Only guides that are published are shown. */
  guides: string[];
  /** Heading for the formula box, worded the way people search for it ("Relative risk formula"). Defaults to "Formula". */
  formulaName?: string;
  example?: WorkedExample;
  /** What the shared headings call the tool ("When to use this builder"). Defaults to "calculator". */
  noun?: "builder";
  /** Only the Questionnaire Builder has this: what it makes can be published in a project, and the responses analysed there. */
  study?: ToolInStudy;
};

export const SEO_PAGES: SeoPage[] = [
  {
    slug: "sample-size-calculator",
    tool: "sample-size-proportion",
    title: "Sample Size Calculator for Health Research",
    description: "Free sample size calculator for prevalence studies, group comparisons, case-control, cohort and survival designs, with formulas, steps and references.",
    h1: "Sample Size Calculator for Health Research",
    lead: "Work out how many participants your study needs. The calculator below estimates a single proportion, such as the prevalence of a condition in a cross-sectional survey. Choose another design from the list if you are comparing groups.",
    whenToUse: [
      "You are planning a cross-sectional survey or prevalence study and want a sample that gives a chosen margin of error.",
      "You are comparing two groups, two proportions or two means, and need enough participants for a stated power.",
      "You are planning a case-control, cohort, survival, paired or repeated-measures study and want the calculation written up for a protocol or an ethics application.",
    ],
    steps: [
      "Choose the design that matches your main research question. The calculators listed below cover the common designs.",
      "Enter the expected value from a pilot study or earlier published work. If you have no estimate for a proportion, 0.5 gives the largest and therefore safest sample.",
      "Set the confidence level and, for group comparisons, the power. 95% confidence and 80% power are common conventions, not rules.",
      "Add allowances for the design effect, a finite population and non-response if they apply.",
      "Copy the sentence and formula into your protocol and keep the references the calculator shows.",
    ],
    interpret: [
      "The result is the smallest number of participants who need to provide data. Increase it for expected dropout or non-response, which the single-proportion calculator can do for you.",
      "A sample size is only as good as its inputs. Small changes to the expected effect or proportion can change the result a lot, so try a few plausible values and report the one you chose and why.",
      "Ask a statistician to check the plan if your design is complex, for example clustered sampling or adjustment for several confounders.",
    ],
    alsoTools: [
      "sample-size-mean", "sample-size-two-proportions", "sample-size-two-means", "sample-size-paired-means", "sample-size-case-control",
      "sample-size-matched-case-control", "sample-size-cohort", "sample-size-survival", "sample-size-cluster-trial", "sample-size-diagnostic-accuracy",
      "sample-size-pre-post", "sample-size-repeated-measures", "statistical-power-calculator", "design-effect", "finite-population-correction", "nonresponse-adjustment",
    ],
    faqs: [
      { q: "What do I need to calculate a sample size?", a: "Usually the expected size of the effect or the proportion, the confidence level or significance level, the margin of error or the power you want, and the variability of the outcome. Add the dropout or non-response you expect." },
      { q: "What power should I use?", a: "Many studies aim for 80% or 90% power. Higher power needs more participants. State your choice and the reason in the protocol." },
      { q: "How do I allow for dropout or non-response?", a: "Divide the calculated sample size by one minus the expected loss. With 15% expected loss, divide by 0.85. The single-proportion calculator does this when you enter the non-response rate." },
      { q: "Why is the expected proportion set to 0.5?", a: "The product p(1 - p) is largest at 0.5, so assuming 0.5 gives the biggest and safest sample when you have no estimate. Use a better estimate if you have one." },
      { q: "Can this replace a statistician?", a: "No. It follows standard published formulas and shows its assumptions, but it is a planning aid. Complex designs should be reviewed by a statistician." },
    ],
    guides: ["how-to-calculate-sample-size"],
    formulaName: "Sample size formula",
    example: {
      title: "Sample size formula with a worked example",
      formula: "n = Z² × p × (1 - p) / d²",
      setup: "A survey will estimate the prevalence of hypertension among adults in a district. Earlier studies suggest about 30%, the estimate should be within 5 percentage points either way with 95% confidence, and about 10% of the people selected are expected not to take part.",
      steps: [
        "Z for 95% confidence is 1.96, so Z² = 3.8415.",
        "p = 0.30, so p × (1 - p) = 0.30 × 0.70 = 0.21.",
        "d = 0.05, so d² = 0.0025.",
        "n = 3.8415 × 0.21 / 0.0025 = 322.7, which rounds up to 323 completed interviews.",
        "Allow for 10% non-response: 322.7 / (1 - 0.10) = 358.5, which rounds up to 359.",
      ],
      result: "Invite 359 adults to end with about 323 responses. In the protocol, report the expected prevalence and where it came from, the margin of error, the confidence level and the non-response allowance. If you sample clusters such as villages, multiply by the design effect as well.",
      inputs: { p: "0.3", d: "0.05", nonresponse: "0.1" },
      check: ["322.6825", "358.5362", "359"],
    },
  },
  {
    slug: "chi-square-calculator",
    tool: "chi-square-test",
    title: "Chi-Square Test Calculator (Any Table, Goodness of Fit)",
    description: "Free chi-square calculator for contingency tables of any size, goodness of fit, and p-values or critical values from a chi-square statistic, with steps.",
    h1: "Chi-Square Test Calculator",
    lead: "Run a chi-square test of independence on a table of counts of any size, test goodness of fit against expected proportions, or get the p-value and critical values for a chi-square statistic. Each result shows the expected counts, the degrees of freedom and the working.",
    whenToUse: [
      "You have two categorical variables, such as an exposure and an outcome or a group and a response category, and want to test whether they are associated. The table can have up to 10 rows and 10 columns.",
      "You have counts in categories from one sample and want to test whether they match proportions set in advance, such as equal numbers in each category or a known population distribution (goodness of fit).",
      "You already have a chi-square statistic, for example from a paper or from software output, and need its p-value or the critical value for your degrees of freedom.",
      "Your observations are independent, so each participant is counted once. For paired or matched counts, use McNemar's test instead.",
    ],
    steps: [
      "Choose the test: independence, goodness of fit, or the p-value from a statistic.",
      "For a test of independence, enter the observed counts with one group per row. Add rows or columns as needed, or paste the table from a spreadsheet into the first cell.",
      "For goodness of fit, enter the count in each category and, if you have them, the expected proportions in the same order. Leave the expected proportions blank to test equal proportions.",
      "Select Calculate and read the p-value, then check the expected counts before you rely on it.",
      "Copy the methods sentence into your report, with the test, the degrees of freedom and the p-value.",
    ],
    interpret: [
      "The p-value is the probability of seeing a difference from the expected counts at least this large if the null hypothesis were true: independence for a table, the stated proportions for goodness of fit. A small p-value is evidence against the null hypothesis. It is not proof of a causal link.",
      "Cramer's V describes the strength of an association on a scale from 0 to 1. Report it with the p-value, because a large sample can make a trivial association statistically significant.",
      "Adjusted residuals show which cells drive the result. A value beyond plus or minus 1.96 marks a cell with more (positive) or fewer (negative) observations than independence predicts.",
      "If more than 20% of the expected counts are below 5, or any is below 1, the chi-square approximation can be poor. Combine sparse categories where that makes sense, or use Fisher's exact test for a 2 x 2 table.",
      "To describe how much more or less likely an outcome is in one group, use the odds ratio or relative risk calculators.",
    ],
    alsoTools: ["fishers-exact-test", "odds-ratio-calculator", "relative-risk-calculator", "epidemiology-2x2-table", "simple-logistic-regression"],
    faqs: [
      { q: "When should I use the chi-square test?", a: "Use it to test whether two categorical variables are associated, or whether counts in categories match expected proportions, when the observations are independent and the expected counts are large enough, commonly at least 5 in most cells." },
      { q: "What is the difference between the test of independence and goodness of fit?", a: "The test of independence compares two categorical variables recorded for the same participants, laid out as a table of rows and columns. Goodness of fit looks at one categorical variable and compares its counts with proportions you set before seeing the data." },
      { q: "How do I work out the degrees of freedom?", a: "For a test of independence they equal (rows - 1) x (columns - 1), so a 2 x 2 table has 1 and a 3 x 4 table has 6. For goodness of fit they equal the number of categories minus 1." },
      { q: "How do I find the critical value of chi-square?", a: "Choose 'p-value from a statistic' as the test and enter the degrees of freedom. The calculator lists the critical values for significance levels of 0.10, 0.05, 0.01 and 0.001, the values a printed chi-square table gives." },
      { q: "Should I use the Yates continuity correction?", a: "Opinions differ. The correction applies only to 2 x 2 tables and makes the test more conservative. Many analysts use Pearson's chi-square when expected counts are adequate and Fisher's exact test when they are small. State which one you used." },
      { q: "Does a significant result mean the exposure causes the outcome?", a: "No. The test shows an association in your data. Causation depends on the study design and on ruling out bias and confounding." },
    ],
    guides: ["choosing-a-statistical-test", "understanding-p-values-and-confidence-intervals"],
  },
  {
    slug: "odds-ratio-calculator",
    tool: "odds-ratio-calculator",
    title: "Odds Ratio Calculator with Confidence Interval",
    description: "Free odds ratio calculator from a 2x2 table with a log-scale confidence interval. Also shows relative risk, risk difference and NNT. No account needed.",
    h1: "Odds Ratio Calculator",
    lead: "Estimate the odds ratio and its confidence interval from a 2 x 2 table. The same table also gives the relative risk, the risk difference and the number needed to treat where those measures are valid.",
    whenToUse: [
      "You have a case-control study and want to describe the association between an exposure and a disease.",
      "You have cohort or cross-sectional counts and want the odds ratio alongside the relative risk.",
      "You want a quick crude estimate before running a logistic regression that adjusts for other variables.",
    ],
    steps: [
      "Put exposure in the rows and outcome in the columns, so a is exposed with the outcome and d is unexposed without it.",
      "Enter the four counts and choose a confidence level.",
      "Read the odds ratio and its interval. Check whether the interval includes 1.",
      "Copy the result sentence into your methods or results section.",
    ],
    interpret: [
      "An odds ratio of 1 means no association. A value above 1 means the odds of the outcome are higher in the exposed group, and a value below 1 means they are lower.",
      "If the confidence interval includes 1, the data are compatible with no association at that confidence level. A wide interval means the estimate is imprecise.",
      "The odds ratio overstates the relative risk when the outcome is common, so do not read it as a risk ratio unless the outcome is rare. In a cohort or cross-sectional study, the relative risk is usually easier to interpret.",
      "The estimate is crude. It is not adjusted for confounding, so use regression when other variables matter.",
    ],
    alsoTools: ["relative-risk-calculator", "risk-difference-calculator", "epidemiology-2x2-table", "chi-square-calculator", "fishers-exact-test", "simple-logistic-regression", "sample-size-case-control"],
    faqs: [
      { q: "What is an odds ratio?", a: "The odds of the outcome in the exposed group divided by the odds of the outcome in the unexposed group, where odds are the number with the outcome divided by the number without it." },
      { q: "How is the confidence interval calculated?", a: "On the log scale: the natural log of the odds ratio plus or minus the critical value times the square root of the sum of the reciprocals of the four cell counts (Woolf's method). The ends are then converted back with the exponential function." },
      { q: "What if one of the cells is zero?", a: "The odds ratio is undefined with a zero cell, so this calculator adds 0.5 to every cell, a common correction, and says so in the result notes. With very small counts consider Fisher's exact test." },
      { q: "Is an odds ratio the same as a risk ratio?", a: "No. They are similar only when the outcome is rare. When the outcome is common, the odds ratio is further from 1 than the risk ratio." },
      { q: "Can I use an odds ratio from a case-control study?", a: "Yes. In a case-control study the odds ratio is the standard measure of association, because risk cannot be estimated directly when cases and controls are sampled separately." },
    ],
    guides: ["how-to-choose-a-study-design", "understanding-p-values-and-confidence-intervals"],
    formulaName: "Odds ratio formula",
    example: {
      title: "Odds ratio formula: worked example",
      formula: "OR = (a × d) / (b × c)",
      setup: "In a 2x2 table, 40 of 100 exposed people and 20 of 100 unexposed people had the outcome, so a = 40, b = 60, c = 20 and d = 80. These are the numbers the calculator opens with.",
      steps: [
        "Odds of the outcome in the exposed: a / b = 40 / 60 = 0.667.",
        "Odds in the unexposed: c / d = 20 / 80 = 0.25.",
        "Odds ratio: 0.667 / 0.25 = 2.67, the same as (40 × 80) / (60 × 20) = 3,200 / 1,200.",
        "Standard error of ln(OR) (Woolf): √(1/40 + 1/60 + 1/20 + 1/80) = 0.3227.",
        "95% confidence interval: exp(ln 2.67 ± 1.96 × 0.3227) = 1.42 to 5.02.",
      ],
      result: "OR 2.67 (95% CI 1.42 to 5.02). The relative risk from the same table is 2.0: because the outcome is common (20% and 40%), the odds ratio lies further from 1 than the relative risk.",
      inputs: {},
      check: ["2.667 (1.417 to 5.02)", "2 (1.263 to 3.167)"],
    },
  },
  {
    slug: "diagnostic-accuracy-calculator",
    tool: "diagnostic-test-calculator",
    title: "Diagnostic Test Accuracy Calculator",
    description: "Free calculator for sensitivity, specificity, PPV, NPV, likelihood ratios and diagnostic odds ratio with confidence intervals from a 2x2 table.",
    h1: "Diagnostic Test Accuracy Calculator",
    lead: "Compare a test result with a reference standard and get sensitivity, specificity, predictive values, likelihood ratios and the diagnostic odds ratio, each with a confidence interval where one applies.",
    whenToUse: [
      "You are evaluating a screening or diagnostic test against a reference standard in a study sample.",
      "You need sensitivity and specificity with confidence intervals for a protocol, thesis or manuscript.",
      "You want likelihood ratios to update the probability of disease after a positive or negative result.",
    ],
    steps: [
      "Enter the true positives, false positives, false negatives and true negatives from your 2 x 2 table.",
      "Choose a confidence level.",
      "Read sensitivity, specificity and the predictive values with their intervals.",
      "Check the prevalence in your sample before you interpret the predictive values.",
    ],
    interpret: [
      "Sensitivity is the proportion of people with the disease who test positive. Specificity is the proportion of people without the disease who test negative.",
      "Positive and negative predictive values depend on how common the disease is. The values shown apply only at the prevalence in your sample, so they may not transfer to a population where the disease is rarer or commoner.",
      "A positive likelihood ratio well above 1 and a negative likelihood ratio well below 1 mean the test changes the probability of disease substantially. The farther from 1, the stronger the evidence.",
      "Results depend on the quality of the reference standard and on how participants were selected. Report the study following the STARD guideline.",
    ],
    alsoTools: ["sample-size-diagnostic-accuracy", "odds-ratio-calculator", "prevalence-calculator", "epidemiology-2x2-table"],
    faqs: [
      { q: "What is the difference between sensitivity and specificity?", a: "Sensitivity measures how well a test detects people who have the disease. Specificity measures how well it correctly clears people who do not." },
      { q: "Why do predictive values change with prevalence?", a: "A positive result is more likely to be a true positive when the disease is common and more likely to be a false positive when it is rare, even if sensitivity and specificity stay the same." },
      { q: "What is a likelihood ratio?", a: "The positive likelihood ratio is sensitivity divided by one minus specificity. The negative likelihood ratio is one minus sensitivity divided by specificity. They describe how much a result shifts the odds of disease." },
      { q: "Do I need a reference standard?", a: "Yes. Accuracy is measured against the best available way of knowing who truly has the disease. Without a reference standard the figures cannot be interpreted." },
      { q: "How many participants do I need for a diagnostic accuracy study?", a: "Use the diagnostic accuracy sample size calculator, which sizes the study for a target sensitivity or specificity with a chosen precision." },
    ],
    guides: ["reporting-guidelines-explained", "how-to-choose-a-study-design"],
    formulaName: "Sensitivity and specificity formulas",
    example: {
      title: "Sensitivity and specificity: worked example",
      formula: "Sensitivity = TP / (TP + FN)    Specificity = TN / (TN + FP)",
      setup: "A rapid test was compared with the reference standard in 300 people: 100 had the disease and 200 did not. The test was positive in 90 of those with the disease (true positives) and in 30 of those without it (false positives). These are the numbers the calculator opens with.",
      steps: [
        "False negatives: 100 - 90 = 10. True negatives: 200 - 30 = 170.",
        "Sensitivity = 90 / (90 + 10) = 90.0%.",
        "Specificity = 170 / (170 + 30) = 85.0%.",
        "Positive predictive value = 90 / (90 + 30) = 75.0%. Negative predictive value = 170 / (170 + 10) = 94.4%.",
        "Positive likelihood ratio = 0.90 / (1 - 0.85) = 6. Negative likelihood ratio = (1 - 0.90) / 0.85 = 0.118.",
      ],
      result: "Sensitivity 90.0% (95% CI 82.6% to 94.5%) and specificity 85.0% (79.4% to 89.3%), with Wilson intervals. The predictive values apply only at this sample's prevalence of 33.3%; in a population where the disease is rarer, the positive predictive value will be lower.",
      inputs: {},
      check: ["90.0% (82.6% to 94.5%)", "85.0% (79.4% to 89.3%)", "75.0%", "94.4%", "0.118", "33.3%"],
    },
  },
  {
    slug: "statistical-power-calculator",
    tool: "statistical-power-two-proportions",
    title: "Statistical Power Calculator for Two Groups",
    description: "Free power calculator for comparing two proportions or two means. Find the power of your design at a given sample size, with the formula and references.",
    h1: "Statistical Power Calculator",
    lead: "Find the power of a comparison between two groups at the sample size you can achieve. The calculator below compares two proportions. Use the link for two means if your outcome is a continuous measurement.",
    whenToUse: [
      "Your sample size is limited, for example by a fixed number of patients, and you want to know the power you have.",
      "You are checking a plan for a sensitivity analysis, to see how power changes if the effect is smaller than expected.",
      "An ethics committee or supervisor has asked you to justify that the study can detect a meaningful difference.",
    ],
    steps: [
      "Enter the number of participants in the first group and the expected proportions in both groups.",
      "Set the confidence level and the allocation ratio between the groups.",
      "Read the power. Try smaller differences to see how quickly it falls.",
      "If the power is too low, plan more participants with the matching sample size calculator.",
    ],
    interpret: [
      "Power is the probability that the study detects a true difference of the size you entered, using your sample size and significance level. Many studies aim for 80% or 90%.",
      "Choose a difference that would matter in practice, not simply the one that makes the study feasible.",
      "Power should be planned before the data are collected. Calculating power afterwards from the observed result adds nothing beyond the p-value, so report a confidence interval instead.",
    ],
    alsoTools: ["statistical-power-two-means", "sample-size-two-proportions", "sample-size-two-means", "effect-size"],
    faqs: [
      { q: "What is statistical power?", a: "The probability of detecting an effect of a stated size when the effect truly exists. It is one minus the chance of a false negative." },
      { q: "What is a good level of power?", a: "Conventions of 80% or 90% are widely used. The right level depends on the consequences of missing a real effect, so justify your choice." },
      { q: "How can I increase power?", a: "Increase the sample size, study a larger effect, reduce variability in the outcome, or accept a higher significance level. Each choice has costs that you should state." },
      { q: "Is this the same as a sample size calculation?", a: "They use the same quantities. A sample size calculation solves for the number of participants at a chosen power. A power calculation solves for the power at a fixed number of participants." },
      { q: "Can I use this after my study to show it was powered?", a: "Power calculated from the observed result is not informative. Report the effect estimate with its confidence interval instead." },
    ],
    guides: ["how-to-calculate-sample-size", "understanding-p-values-and-confidence-intervals"],
  },
  {
    slug: "relative-risk-calculator",
    tool: "relative-risk-calculator",
    title: "Relative Risk Calculator with Confidence Interval",
    description: "Free relative risk (risk ratio) calculator from a 2x2 table, with the formula, a confidence interval, risk difference and NNT. No account needed.",
    h1: "Relative Risk Calculator",
    lead: "Calculate the relative risk, also called the risk ratio, from a 2 x 2 table of exposure and outcome. The calculator shows the risk in each group, the relative risk with its confidence interval, the odds ratio, the risk difference and the number needed to treat or harm.",
    whenToUse: [
      "You followed exposed and unexposed people over time, as in a cohort study or a randomised trial, and counted who developed the outcome.",
      "You have cross-sectional data and want to compare the proportion with a condition between two groups. The same calculation then gives a prevalence ratio.",
      "Not for case-control data: there the number of cases is fixed by the design, so risks cannot be estimated. Use the odds ratio calculator instead.",
    ],
    steps: [
      "Arrange your data as a 2 x 2 table, with exposure in the rows and the outcome in the columns.",
      "Enter a, exposed with the outcome; b, exposed without; c, unexposed with the outcome; and d, unexposed without.",
      "Choose the confidence level.",
      "Read the relative risk and its confidence interval, then check the risk in each group and the risk difference.",
    ],
    interpret: [
      "The relative risk is the risk in the exposed divided by the risk in the unexposed: RR = [a / (a + b)] / [c / (c + d)]. A value of 1 means the same risk in both groups. Above 1 the exposure goes with a higher risk, below 1 with a lower risk.",
      "An RR of 2 means the outcome was twice as common in the exposed group. An RR of 0.75 means it was 25% less common, a relative risk reduction of 1 - RR.",
      "If the confidence interval includes 1, the data are consistent with no difference in risk. The interval is calculated on the log scale (Katz method).",
      "Report the absolute risks or the risk difference as well. A large relative risk for a rare outcome can still mean few extra cases.",
      "The estimate is crude. It does not adjust for confounding, which needs a stratified or regression analysis.",
    ],
    alsoTools: ["odds-ratio-calculator", "risk-difference-calculator", "epidemiology-2x2-table", "chi-square-calculator", "incidence-rate-calculator"],
    faqs: [
      { q: "What is the formula for relative risk?", a: "RR = risk in the exposed / risk in the unexposed = [a / (a + b)] / [c / (c + d)], where a and b are the exposed with and without the outcome, and c and d are the unexposed with and without the outcome." },
      { q: "What is the difference between relative risk and odds ratio?", a: "The relative risk compares probabilities and the odds ratio compares odds. When the outcome is rare the two are close. When it is common the odds ratio lies further from 1 than the relative risk. Case-control studies can estimate only the odds ratio." },
      { q: "How is the confidence interval for relative risk calculated?", a: "On the log scale: ln(RR) plus or minus z x SE, with SE = sqrt(1/a - 1/(a + b) + 1/c - 1/(c + d)), and the limits are then exponentiated. If any cell is zero, 0.5 is added to every cell first." },
      { q: "What is the relative risk reduction?", a: "For a protective exposure, the relative risk reduction is 1 - RR. An RR of 0.6 is a 40% relative reduction. The absolute risk reduction is the risk difference, and the number needed to treat is 1 divided by it." },
      { q: "Is relative risk the same as risk ratio?", a: "Yes, the two names mean the same measure. A rate ratio is different: it compares incidence rates that use person-time in the denominator." },
    ],
    guides: ["how-to-choose-a-study-design", "understanding-p-values-and-confidence-intervals"],
    formulaName: "Relative risk formula",
    example: {
      title: "Relative risk formula: worked example",
      formula: "RR = [a / (a + b)] / [c / (c + d)]",
      setup: "In a cohort study, 40 of 100 exposed people and 20 of 100 unexposed people developed the outcome. In the 2x2 table, a = 40 and b = 60 are the exposed with and without the outcome, and c = 20 and d = 80 are the unexposed with and without it. These are the numbers the calculator opens with.",
      steps: [
        "Risk in the exposed: a / (a + b) = 40 / 100 = 0.40.",
        "Risk in the unexposed: c / (c + d) = 20 / 100 = 0.20.",
        "Relative risk: 0.40 / 0.20 = 2.0.",
        "Standard error of ln(RR) (Katz): √(1/40 - 1/100 + 1/20 - 1/100) = √0.055 = 0.2345.",
        "95% confidence interval: exp(ln 2.0 ± 1.96 × 0.2345) = exp(0.6931 ± 0.4597) = 1.26 to 3.17.",
        "Risk difference: 0.40 - 0.20 = 0.20, so the number needed to harm is 1 / 0.20 = 5.",
      ],
      result: "The exposed had twice the risk of the unexposed: RR 2.0 (95% CI 1.26 to 3.17). For a protective exposure the relative risk is below 1; with RR = 0.75, the relative risk reduction is 1 - 0.75 = 0.25, or 25%.",
      inputs: {},
      check: ["2 (1.263 to 3.167)", "40.0%", "20.0%", "0.2 (0.076 to 0.324)", "Number needed to harm"],
    },
  },
  {
    slug: "design-effect",
    tool: "design-effect",
    title: "Design Effect Calculator (DEFF) for Cluster Sampling",
    description: "Free design effect calculator: DEFF = 1 + (m - 1) x ICC for cluster samples, or Kish's DEFF from survey weights, with the effective sample size.",
    h1: "Design Effect Calculator",
    lead: "Work out the design effect (DEFF) of a cluster sample from the average cluster size and the intracluster correlation, or of a weighted survey from its weights. The calculator also gives the effective sample size: the number of independent observations your sample is worth.",
    whenToUse: [
      "You are planning a cluster survey, for example households within villages or patients within clinics, and need to inflate a simple random sample size.",
      "You are planning a cluster randomised trial and need to allow for the correlation of outcomes within clusters.",
      "You have survey weights and want to know how much unequal weighting reduces your precision.",
    ],
    steps: [
      "Choose the source of the design effect: clustering or unequal weights.",
      "For clustering, enter the average number of participants per cluster (m) and the intracluster correlation coefficient (ICC), taken from a pilot or a published study of a similar outcome and setting.",
      "Optionally enter your total sample size to see the effective sample size.",
      "For weights, paste one weight per respondent.",
      "Multiply the sample size from a simple random sample calculation by the design effect to get the sample you need.",
    ],
    interpret: [
      "A design effect of 1 means the design is as precise as a simple random sample. A design effect of 2 means you need twice as many participants for the same precision.",
      "Even a small ICC matters when clusters are large: with 20 participants per cluster and an ICC of 0.05, DEFF = 1 + 19 x 0.05 = 1.95.",
      "The effective sample size is n divided by DEFF. Report it alongside the number of participants.",
      "Cluster surveys often assume a design effect of 2 when no better estimate is available. That is a convention, not a rule, so state the value you used and where it came from.",
    ],
    alsoTools: ["sample-size-calculator", "sample-size-cluster-trial", "finite-population-correction", "nonresponse-adjustment"],
    faqs: [
      { q: "What is a design effect?", a: "The ratio of the variance of an estimate under your actual sampling design to its variance under a simple random sample of the same size. It shows how much precision clustering or weighting costs." },
      { q: "How do I calculate the design effect for a cluster sample?", a: "DEFF = 1 + (m - 1) x ICC, where m is the average cluster size and ICC is the intracluster correlation coefficient (Kish, 1965). Unequal cluster sizes increase the design effect, so the formula with the mean size is an approximation." },
      { q: "Where do I find an ICC?", a: "From a pilot study, an earlier survey of the same outcome in a similar setting, or published lists of ICCs. Values differ by outcome and setting, so try a range of plausible values." },
      { q: "What is Kish's design effect for weights?", a: "DEFF = n x sum(w^2) / (sum w)^2, which equals 1 plus the squared coefficient of variation of the weights. It covers the effect of weighting only, not clustering or stratification." },
      { q: "How do I use the design effect in a sample size calculation?", a: "Multiply the sample size for a simple random sample by the design effect, then allow for non-response. For example, 385 x 1.95 = 750.75, which rounds up to 751 participants before non-response." },
    ],
    guides: ["how-to-calculate-sample-size"],
    formulaName: "Design effect formula",
    example: {
      title: "Design effect formula: worked example",
      formula: "DEFF = 1 + (m - 1) × ICC    Effective sample size = n / DEFF",
      setup: "A household survey samples 30 villages with an average of 20 respondents each, 600 people in all. A published survey of the same outcome in a similar setting reported an intracluster correlation (ICC) of 0.05.",
      steps: [
        "DEFF = 1 + (20 - 1) × 0.05 = 1 + 0.95 = 1.95.",
        "Effective sample size = 600 / 1.95 = 307.7.",
        "Planning the other way round: a simple random sample of 323 becomes 323 × 1.95 = 629.9, rounded up to 630, with clusters of 20.",
      ],
      result: "The 600 clustered interviews carry about as much information as 308 independent ones. Report the design effect, the average cluster size and the source of the ICC.",
      inputs: { n: "600" },
      check: ["1.95", "307.7"],
    },
  },
  {
    slug: "incidence-rate-calculator",
    tool: "incidence-rate-calculator",
    title: "Incidence Rate Calculator with Confidence Interval",
    description: "Free incidence rate calculator: new cases per person-time, per 1,000 or 100,000 person-years, with an exact Poisson confidence interval.",
    h1: "Incidence Rate Calculator",
    lead: "Calculate an incidence rate, also called incidence density, from the number of new cases and the total person-time at risk. The result is reported per the unit you choose, such as 1,000 person-years, with an exact Poisson confidence interval.",
    whenToUse: [
      "Participants were followed for different lengths of time, for example because they joined late, were lost to follow-up or died of another cause.",
      "You want to report how fast new cases occur in a cohort, a surveillance system or a registry.",
      "If everyone was followed for the same fixed period and you want the proportion who developed the outcome, use cumulative incidence in the prevalence calculator instead.",
    ],
    steps: [
      "Count the new events during follow-up, among people who were free of the outcome at the start.",
      "Add up the person-time at risk. Each participant contributes time from entry until the event, the end of the study or loss to follow-up, whichever comes first.",
      "Enter the number of events, the total person-time and the unit to report per, such as 1000 for a rate per 1,000 person-years.",
      "Choose the confidence level and read the rate and its exact interval.",
    ],
    interpret: [
      "Incidence rate = new events / total person-time at risk. 12 events over 3,400 person-years is 12 / 3,400 = 0.0035 per person-year, or 3.53 per 1,000 person-years.",
      "A rate has units of 1 / time. It is not a proportion, and it can be larger than 1 when events are frequent and the time unit is long.",
      "The exact (Garwood) interval is based on the Poisson distribution and works for small counts, including zero events.",
      "The calculation assumes a constant rate over follow-up. If the rate changes over time, report rates for separate periods.",
    ],
    alsoTools: ["prevalence-calculator", "relative-risk-calculator", "sample-size-cohort", "sample-size-survival"],
    faqs: [
      { q: "What is the formula for incidence rate?", a: "Incidence rate = number of new cases / total person-time at risk. Multiply by 1,000 or 100,000 to report it per 1,000 or 100,000 person-years." },
      { q: "What is the difference between incidence rate and cumulative incidence?", a: "The incidence rate divides new cases by person-time, so it handles different follow-up times. Cumulative incidence, or risk, is the proportion of an at-risk group that develops the outcome over a stated period." },
      { q: "How do I calculate person-time?", a: "Add up the time each participant was at risk. 100 people each followed for 2 years without the event give 200 person-years. When individual times are not known, the population at risk at the middle of the period times the length of the period is a common approximation." },
      { q: "How is the confidence interval calculated?", a: "With the exact Poisson (Garwood) method: the limits come from chi-square quantiles with 2d and 2(d + 1) degrees of freedom, where d is the number of events, divided by twice the person-time. With zero events the lower limit is 0." },
      { q: "How do I compare incidence rates between two groups?", a: "This calculator gives one rate with its interval. To compare two groups, divide one rate by the other to get the incidence rate ratio, and use a method for comparing Poisson rates, such as Poisson regression." },
    ],
    guides: ["how-to-choose-a-study-design"],
    formulaName: "Incidence rate formula",
    example: {
      title: "Incidence rate formula: worked example",
      formula: "Incidence rate = new cases / person-time at risk",
      setup: "850 people free of the disease were followed for an average of 4 years each, 3,400 person-years in total, and 12 developed it. These are the numbers the calculator opens with.",
      steps: [
        "Person-time: 850 people × 4 years = 3,400 person-years. When follow-up differs between people, add up each person's time at risk instead.",
        "Rate = 12 / 3,400 = 0.00353 new cases per person-year.",
        "Per 1,000 person-years: 0.00353 × 1,000 = 3.53.",
        "95% exact Poisson confidence interval: 1.82 to 6.17 per 1,000 person-years.",
      ],
      result: "3.53 new cases per 1,000 person-years (12 cases in 3,400 person-years; 95% CI 1.82 to 6.17). Cumulative incidence divides new cases by the number at risk at the start instead, 12 / 850 = 1.4%, and is only valid when everyone is followed for the same length of time.",
      inputs: {},
      check: ["3.529", "1.824 to 6.165"],
    },
  },
  {
    slug: "two-sample-t-test",
    tool: "two-sample-t-test",
    title: "Two-Sample t-Test Calculator (Welch and Student)",
    description: "Free two-sample t-test for two independent groups. Paste raw data and get t, degrees of freedom, p-value, mean difference with CI and Cohen's d.",
    h1: "Two-Sample t-Test Calculator",
    lead: "Compare the means of two independent groups. Paste the values for each group and read the t statistic, degrees of freedom, p-value, mean difference with its confidence interval and Cohen's d. Welch's test is the default because it does not assume equal variances.",
    whenToUse: [
      "Your outcome is a continuous measurement, such as blood pressure or a test score, recorded in two separate groups of different people.",
      "The data in each group are roughly normal, or each group is large enough for its mean to be approximately normal.",
      "If the same people were measured twice, or the groups are matched pairs, use the paired t-test. For three or more groups, use one-way ANOVA.",
    ],
    steps: [
      "Paste the values for group 1 and group 2, separated by spaces, commas or new lines. The groups can have different sizes.",
      "Choose Welch's test (variances not assumed equal) or Student's test (equal variances assumed).",
      "Choose the confidence level.",
      "Read the p-value, then the mean difference and its confidence interval, which show the size and precision of the difference.",
    ],
    interpret: [
      "Welch's test uses t = (m1 - m2) / sqrt(s1^2/n1 + s2^2/n2) with the Welch-Satterthwaite degrees of freedom, which are usually not a whole number.",
      "Student's test pools the two variances and uses df = n1 + n2 - 2. Use it only if you have good reason to think the variances are equal. Welch's test loses little when they are.",
      "The p-value is the probability of a difference at least this large if the two population means were equal. The confidence interval for group 1 minus group 2 says more: it shows the range of differences the data are consistent with.",
      "Cohen's d expresses the difference in standard deviation units, which helps compare results across studies.",
    ],
    alsoTools: ["paired-t-test", "one-sample-t-test", "one-way-anova", "descriptive-statistics", "effect-size", "sample-size-two-means"],
    faqs: [
      { q: "Should I use Welch's or Student's t-test?", a: "Welch's test is the safer default. It does not assume that the two groups have equal variances and performs almost as well as Student's test when they do." },
      { q: "What are the degrees of freedom for a two-sample t-test?", a: "For Student's test, n1 + n2 - 2. For Welch's test, the Welch-Satterthwaite approximation: (s1^2/n1 + s2^2/n2)^2 / [(s1^2/n1)^2/(n1 - 1) + (s2^2/n2)^2/(n2 - 1)]." },
      { q: "What are the assumptions of the two-sample t-test?", a: "Independent observations within and between the groups, and outcomes that are approximately normal in each group or groups large enough for the means to be approximately normal. Student's version also assumes equal variances." },
      { q: "What if my data are skewed?", a: "With small, clearly skewed samples, consider a transformation such as the logarithm, or a rank-based test such as the Mann-Whitney U test, which this calculator does not perform." },
      { q: "How many participants do I need?", a: "Use the two means sample size calculator, which works out the number per group for a chosen difference, standard deviation, significance level and power." },
    ],
    guides: ["choosing-a-statistical-test", "understanding-p-values-and-confidence-intervals"],
    formulaName: "Two-sample t-test formula",
    example: {
      title: "Two-sample t-test formula: worked example",
      formula: "t = (mean1 - mean2) / √(s1²/n1 + s2²/n2)    (Welch)",
      setup: "Group 1 has 10 values with mean 5.55 and standard deviation 0.5297. Group 2 has 8 values with mean 6.9375 and standard deviation 0.3021. These are the data the calculator opens with.",
      steps: [
        "Difference in means: 5.55 - 6.9375 = -1.3875.",
        "Standard error (Welch): √(0.5297²/10 + 0.3021²/8) = √(0.028056 + 0.011406) = 0.19865.",
        "t = -1.3875 / 0.19865 = -6.98.",
        "Welch-Satterthwaite degrees of freedom: 14.7. The two-sided p-value is below 0.0001.",
        "If equal variances are assumed (Student's t-test), the pooled standard deviation gives t = -6.58 on 10 + 8 - 2 = 16 degrees of freedom.",
      ],
      result: "Welch's t-test: t(14.7) = -6.98, p < 0.0001; mean difference -1.39 (95% CI -1.81 to -0.96). Welch's version is the default because it stays valid when the two groups have different variances.",
      inputs: {},
      check: ["-6.9846", "14.68", "-1.3875", "-1.8117 to -0.9633"],
    },
  },
  {
    slug: "questionnaire-builder",
    tool: "questionnaire-builder",
    title: "Free Questionnaire Builder for Research Surveys",
    description: "Build a research questionnaire online with answer types, skip logic and wording checks. Export a printable form, a codebook and an XLSForm for KoBo or ODK.",
    h1: "Questionnaire Builder for Research",
    lead: "Write the questions for a survey or data collection form and choose how each one is answered. Download a printable questionnaire, a codebook and an XLSForm.",
    whenToUse: [
      "You are drafting a data collection instrument for a survey, a cross-sectional study or a clinical audit.",
      "You plan to collect data on phones or tablets with KoBoToolbox or ODK and want a starting XLSForm.",
      "You want a codebook with variable names and answer codes before data collection starts, so data entry and analysis use the same codes.",
    ],
    steps: [
      "Add your questions, one per row, with a section name for each.",
      "Choose an answer type: choose one, choose all that apply, yes or no, a number, a rating scale, a date, a time, a GPS location or free text. For choice questions, write the answer options one per line.",
      "Add skip logic where it is needed. To ask a question only when question 3 was answered Yes, open it, set 'Ask this question' to question 3 and choose Yes.",
      "Read the wording checks and revise the questions that are flagged.",
      "Download the printable questionnaire, the codebook (CSV) and the XLSForm, and pilot the form with a few respondents before you use it.",
    ],
    interpret: [
      "A flag is a prompt to look again, not an error. A question containing 'and' or 'or' may be double-barrelled, asking about two things at once. Split it if it is.",
      "Leading wording and absolutes such as 'always' or 'never' can push respondents toward an answer. Use neutral wording and offer the full range of answers.",
      "A number without a unit is ambiguous. State the unit, such as years, days or kilograms.",
      "The XLSForm is a starting point. Open it in KoBoToolbox or ODK and preview the form before collecting data.",
    ],
    alsoTools: ["data-dictionary-builder", "variables-and-definitions-builder", "consent-ethics-template-builder", "research-question-builder"],
    faqs: [
      { q: "Is the questionnaire builder free?", a: "Yes. You can write the questions, set skip logic and preview the form without an account. The Build button checks the wording and makes the codebook and the files to download. Building needs a free account, and so does saving the questionnaire to a project. Your questions stay in your browser while you sign in." },
      { q: "Can I use the questionnaire in KoBoToolbox or ODK?", a: "Yes. Download the XLSForm and import it into KoBoToolbox or ODK. Preview the form there and test the skip logic before collecting data." },
      { q: "Can I use the questionnaire in REDCap?", a: "Yes. Build the questionnaire and download the REDCap data dictionary (.csv). In REDCap, upload it under Project Setup, Data Dictionary, then check the form before collecting data. The dictionary holds the main language only." },
      { q: "Can people answer the questionnaire online?", a: "Yes. Save it to a ToProt project, publish it as a web form and turn on its public link. Respondents agree to your consent text, then answer on a phone or a computer. Every plan includes this. Plans differ in how many forms can be open and how many responses they take each month." },
      { q: "What is a double-barrelled question?", a: "A question that asks about two things at once, such as 'Was the clinic clean and were the staff friendly?'. A respondent who agrees with one part and not the other cannot answer it. Split it into two questions." },
      { q: "What is a codebook?", a: "A list of every variable with its name, question text, type and answer codes. It keeps data entry, cleaning and analysis consistent, and it belongs with the protocol." },
      { q: "Does the builder check that my questionnaire is valid?", a: "No. It checks wording patterns only. A questionnaire still needs review by someone who knows the topic and a pilot test, and you should use a validated scale where one exists." },
    ],
    guides: ["how-to-write-a-research-protocol"],
    noun: "builder",
    study: {
      pointer: "Ready to collect answers? Publish the questionnaire as a web form or a public link.",
      does: [
        { id: "types", title: "Ten answer types", text: "From a single choice to a GPS location. Rating scales come with their answer labels." },
        { id: "skip", title: "Skip logic", text: "Ask a question only when an earlier answer calls for it." },
        { id: "checks", title: "Wording checks", text: "Build points out questions that lead people, ask two things at once or leave out a unit." },
        { id: "files", title: "Files for KoBo, ODK and REDCap", text: "Answer codes, allowed ranges and skip logic are already filled in." },
      ],
      after: {
        title: "After the questions are written",
        lead: "Save the questionnaire to a ToProt project to collect and analyse the answers in the same place.",
        steps: [
          { title: "Publish it as a web form", text: "Enter responses on a phone or a computer, one question at a time." },
          { title: "Or share a public link", text: "Anyone with the link can answer after agreeing to your consent text." },
          { title: "Turn the responses into a dataset", text: "Your questions become the column labels, and codes read as answers. When more responses come in, your cleaning is applied again." },
          { title: "Analyse them in Data Studio", text: "Clean the data, run the tests and make charts. Results you link to an objective appear in your dissertation.", link: { label: "See what Data Studio does", href: "/features/data-studio" } },
        ],
        plans: "Every plan, including the free one, can publish a form, share its public link and send the responses to Data Studio. Plans differ in how many forms can be open and how many responses they take each month. On paid plans, editors can enter responses too. Advanced and Teams add data collectors and double entry.",
        clip: CLIPS.questionnaire,
      },
      place: {
        stage: "execution",
        fits: "Questionnaires belong to the third stage of a ToProt project, Research execution, together with Data Studio. The protocol says what to measure, the questionnaire collects it and Data Studio analyses it.",
        comesIn: [
          "The KoBo form your protocol makes from its variables. Import it here, and each variable becomes a question to reword.",
          "The protocol version in force. Every version of the questionnaire records the one it was saved under.",
        ],
        goesTo: "Data Studio and your documents",
        goesOn: [
          "The responses, as a dataset with its labels, answer codes and allowed ranges in place.",
          "Questions you add to the protocol's variables when you save. Their columns in the dataset are linked to those variables.",
          "The latest version, for the appendix of your protocol, the ethics package and the publication package.",
        ],
        worksWith: [
          { name: "KoBoToolbox and ODK", text: "Download the questionnaire as an XLSForm, or import one you already have and edit it here." },
          { name: "REDCap", text: "Download a data dictionary (.csv) and upload it in REDCap under Project Setup, Data Dictionary." },
          { name: "Data collected in KoBoToolbox or REDCap", text: "Import the file they export into Data Studio. Columns named as in the questionnaire can take its labels in one step." },
          { name: "Word and PDF", text: "Download a printable form in Word, or save it as a PDF through your browser's print dialog." },
          { name: "Codebook (CSV)", text: "Download a list of every variable with its question, type and answer codes." },
        ],
        paths: "No stage is locked, so you can start with the questionnaire. For a survey that is not part of a research study, a data collection project holds questionnaires and datasets without a protocol, and a questionnaire can move into a research project later.",
      },
    },
  },
  // Added December 2026: pages that Search Console showed close to the first page of results (positions 11 to 18).
  {
    slug: "prevalence-calculator",
    tool: "prevalence-calculator",
    title: "Prevalence Calculator with Confidence Interval",
    description: "Free prevalence calculator: cases divided by the population, with a Wilson confidence interval and rates per 1,000 and 100,000. Also cumulative incidence.",
    h1: "Prevalence Calculator",
    lead: "Calculate the prevalence of a condition from the number of cases and the number of people examined, with a confidence interval. The same calculator gives cumulative incidence (risk) when you count new cases among people followed over a fixed period.",
    whenToUse: [
      "You have done a cross-sectional survey or screening study and want the proportion of people who have a condition at one point in time (point prevalence).",
      "You followed a group of people who were free of the outcome at the start, all for the same period, and want the proportion who developed it (cumulative incidence, also called risk).",
      "You need the result per 1,000 or per 100,000 people to compare it with published figures.",
    ],
    steps: [
      "Choose the measure: point prevalence or cumulative incidence.",
      "Enter the number of cases. For prevalence, count everyone who has the condition at the time of the survey, new or long-standing. For cumulative incidence, count only new cases during follow-up.",
      "Enter the number of people examined, or for cumulative incidence the number at risk at the start.",
      "Keep the 95% confidence level unless your protocol states another, and select Calculate.",
      "Report the percentage with its confidence interval and the counts it came from, for example 8.4% (42/500; 95% CI 6.3% to 11.2%).",
    ],
    interpret: [
      "Prevalence depends both on how often new cases arise and on how long the condition lasts. A long-lasting condition can have a high prevalence even when few new cases occur, so prevalence alone does not measure risk.",
      "The Wilson interval gives the range of population values compatible with your sample. It behaves well even when the proportion is close to 0 or 1, unlike the simple Wald interval.",
      "The interval reflects sampling error only. It does not correct for a non-random sample, non-response, or a test that misses or over-calls cases.",
      "If people were followed for different lengths of time, cumulative incidence is not appropriate. Use an incidence rate with person-time instead.",
    ],
    alsoTools: ["incidence-rate-calculator", "confidence-interval-proportion", "sample-size-calculator", "relative-risk-calculator"],
    faqs: [
      { q: "How do you calculate prevalence?", a: "Divide the number of people who have the condition by the number of people examined at the same time. 42 cases among 500 people gives 42 / 500 = 0.084, or 8.4%." },
      { q: "What is the difference between prevalence and incidence?", a: "Prevalence counts everyone who has the condition at a point in time, including long-standing cases. Incidence counts only new cases that arise over a period. Cumulative incidence divides new cases by the number at risk at the start; an incidence rate divides them by person-time." },
      { q: "How do I express prevalence per 1,000 or per 100,000?", a: "Multiply the proportion by 1,000 or 100,000. A prevalence of 0.084 is 84 per 1,000 or 8,400 per 100,000. The calculator shows both." },
      { q: "Which confidence interval does the calculator use?", a: "The Wilson score interval (Wilson, 1927). It keeps its stated coverage better than the simple Wald interval, especially with small samples or proportions near 0 or 1." },
      { q: "How many people do I need for a prevalence survey?", a: "Use the sample size calculator for a single proportion. Enter the expected prevalence and the margin of error you can accept, and allow for the design effect if you sample clusters." },
    ],
    guides: ["how-to-calculate-sample-size", "understanding-p-values-and-confidence-intervals"],
    formulaName: "Prevalence formula",
    example: {
      title: "Prevalence formula: worked example",
      formula: "Prevalence = people with the condition / people examined",
      setup: "A screening survey examined 500 children and found 42 with the condition. These are the numbers the calculator opens with.",
      steps: [
        "Prevalence = 42 / 500 = 0.084, or 8.4%.",
        "Per 1,000 children: 0.084 × 1,000 = 84. Per 100,000: 8,400.",
        "Wilson 95% interval: centre (42 + 1.96²/2) / (500 + 1.96²) = 0.0872, half-width 0.0244, giving 6.3% to 11.2%.",
      ],
      result: "Prevalence 8.4% (42/500; 95% CI 6.3% to 11.2%). The interval covers sampling error only, not bias from who was examined or from a test that misses cases.",
      inputs: {},
      check: ["8.40%", "6.3% to 11.2%", "84", "8400"],
    },
  },
  {
    slug: "sample-size-cluster-trial",
    tool: "sample-size-cluster-trial",
    title: "Sample Size Calculator for Cluster Randomised Trials",
    description: "Free sample size calculator for cluster randomised trials: clusters and participants per arm from the ICC, cluster size and effect, for means or proportions.",
    h1: "Sample Size for Cluster Randomised Trials",
    lead: "Work out how many clusters and participants a cluster randomised trial needs. The calculator finds the sample size for an individually randomised trial, inflates it by the design effect from the cluster size and the intracluster correlation (ICC), and converts the result into clusters per arm.",
    whenToUse: [
      "You will randomise whole groups, such as villages, schools, clinics or wards, rather than individual participants.",
      "Your primary outcome is a mean (continuous) or a proportion (binary), compared between two arms of equal size.",
      "You have an estimate of the ICC for your outcome from a pilot study or a similar published trial.",
    ],
    steps: [
      "Choose the outcome type: a mean or a proportion.",
      "For a mean, enter the difference you want to detect and the standard deviation. For a proportion, enter the expected proportion in each arm.",
      "Enter the average number of participants you will enrol per cluster and the ICC.",
      "Set the confidence level and the power, then select Calculate.",
      "Report the design effect, the clusters per arm and the participants per arm, and state where the ICC came from.",
    ],
    interpret: [
      "The design effect is 1 + (m - 1) x ICC. With 20 participants per cluster and an ICC of 0.05 it is 1.95, so the trial needs nearly twice as many participants as an individually randomised one.",
      "Adding clusters increases power more than adding participants to each cluster. When the design effect is large, recruiting more clusters is usually the better choice.",
      "Results with fewer than about 4 to 6 clusters per arm are unreliable, because the calculation relies on a normal approximation. Plan more clusters or ask a statistician.",
      "Unequal cluster sizes increase the design effect. The calculator assumes equal sizes, so treat its result as a minimum when sizes vary.",
    ],
    alsoTools: ["design-effect", "sample-size-two-means", "sample-size-two-proportions", "statistical-power-calculator", "nonresponse-adjustment"],
    faqs: [
      { q: "What is a cluster randomised trial?", a: "A trial in which groups of people, such as households, villages, schools or clinics, are randomised to the intervention or the control arm, and everyone in a cluster receives the same allocation. It is used when the intervention works at group level or when randomising individuals would let the arms contaminate each other." },
      { q: "What is the intracluster correlation coefficient (ICC)?", a: "The share of the total variation in the outcome that lies between clusters rather than within them. It ranges from 0 to 1, and in health research it is often between 0.01 and 0.10." },
      { q: "Where can I find an ICC for my sample size?", a: "From a pilot study, an earlier trial or survey of the same outcome in a similar setting, or published lists of ICCs. Try a range of plausible values, because the result is sensitive to the ICC." },
      { q: "How many clusters do I need?", a: "The calculator gives the clusters per arm for the power you choose. Aim for at least 4 to 6 clusters per arm, and more where possible: with very few clusters the analysis is unreliable." },
      { q: "Does the calculator handle unequal cluster sizes or stratification?", a: "No. It assumes equal cluster sizes and two arms without stratification or matching. For those designs, increase the design effect for unequal sizes or ask a statistician." },
    ],
    guides: ["how-to-calculate-sample-size", "how-to-choose-a-study-design"],
  },
  {
    slug: "sample-size-pre-post",
    tool: "sample-size-pre-post",
    title: "Sample Size for Pre-Post Studies (Change Score, ANCOVA)",
    description: "Free sample size calculator for two groups measured at baseline and follow-up: ANCOVA, change score or follow-up only, using the baseline correlation.",
    h1: "Sample Size for Pre-Post Studies with Two Groups",
    lead: "Work out how many participants per group you need when the outcome is measured at baseline and again at follow-up. The calculator covers three analyses: ANCOVA adjusting for baseline, the change from baseline, and the follow-up value alone, using the correlation between the two measurements.",
    whenToUse: [
      "You are planning a randomised trial or a two-group comparison in which the outcome, such as blood pressure or a symptom score, is measured before and after the intervention.",
      "You want to see how much a baseline measurement reduces the sample size compared with analysing the follow-up value alone.",
      "You have an estimate of the correlation between baseline and follow-up values from earlier data.",
    ],
    steps: [
      "Choose the planned analysis: ANCOVA, change from baseline, or follow-up value only.",
      "Enter the difference in means you want to detect between the groups and the standard deviation of the outcome.",
      "Enter the correlation between the baseline and follow-up values. If you have no estimate, 0.5 is a common starting point; try several values.",
      "Set the confidence level and the power, then select Calculate.",
      "Report the analysis, the correlation you assumed and where it came from, and the number per group.",
    ],
    interpret: [
      "The variance is multiplied by 1 - rho^2 for ANCOVA, by 2(1 - rho) for the change score and by 1 for the follow-up value alone. ANCOVA therefore never needs more participants than either alternative.",
      "A change score needs more participants than the follow-up value alone when the correlation is below 0.5, because subtracting a weakly related baseline adds noise.",
      "With a correlation of 0.5, ANCOVA needs 75% of the sample a follow-up-only comparison needs: the variance factor is 1 - 0.25 = 0.75.",
      "The result is per group. Allow for dropout by dividing by one minus the expected loss.",
    ],
    alsoTools: ["sample-size-two-means", "sample-size-repeated-measures", "sample-size-paired-means", "statistical-power-two-means", "nonresponse-adjustment"],
    faqs: [
      { q: "Why does adjusting for baseline reduce the sample size?", a: "Part of the variation in the follow-up value is explained by the baseline value. ANCOVA removes that part, so the remaining variance is SD^2 x (1 - rho^2) and fewer participants are needed for the same power." },
      { q: "Should I analyse change scores or use ANCOVA?", a: "For randomised trials, ANCOVA adjusting for baseline is usually recommended (Vickers and Altman, 2001). It is at least as efficient as the change score at any correlation and is not biased by chance baseline imbalance." },
      { q: "What correlation between baseline and follow-up should I use?", a: "Use an estimate from a pilot study or earlier data on the same outcome over a similar interval. If none exists, try a range such as 0.3 to 0.7 and report the value you chose." },
      { q: "Is this the same as a before-and-after study?", a: "No. This calculator compares two groups, each measured twice. For one group measured before and after with no comparison group, use the paired means sample size calculator." },
      { q: "What if I measure the outcome at several follow-up visits?", a: "Use the repeated measures sample size calculator, which allows for several measurements per participant." },
    ],
    guides: ["how-to-calculate-sample-size"],
  },
  {
    slug: "simple-logistic-regression",
    tool: "simple-logistic-regression",
    title: "Logistic Regression Calculator: Odds Ratio and p-Value",
    description: "Free simple logistic regression calculator for a binary outcome and one predictor: odds ratio with confidence interval, Wald and likelihood-ratio tests.",
    h1: "Simple Logistic Regression Calculator",
    lead: "Fit a logistic regression with one predictor and a binary outcome coded 0 or 1. Paste the two columns of data to get the intercept and slope, the odds ratio per unit of the predictor with its confidence interval, and the Wald and likelihood-ratio p-values.",
    whenToUse: [
      "Your outcome has two values, such as disease or no disease, coded 1 and 0.",
      "You want to describe how the odds of the outcome change with one predictor, such as age, dose or a test score, or with a binary exposure coded 0 and 1.",
      "You want to check a result from statistical software, or learn how logistic regression works, with a small dataset.",
    ],
    steps: [
      "Paste the predictor values in the first box, one per participant.",
      "Paste the outcomes, coded 0 or 1, in the second box, in the same order.",
      "Set the confidence level, then select Calculate.",
      "Read the odds ratio and its confidence interval, then the p-values.",
      "To adjust for other variables, use multiple logistic regression in Data Studio or other statistical software.",
    ],
    interpret: [
      "The odds ratio is exp(slope): the factor by which the odds of the outcome are multiplied for each one-unit increase in the predictor. An odds ratio of 1.05 per year of age means the odds rise by 5% per year.",
      "A confidence interval that excludes 1 matches a Wald p-value below 1 minus the confidence level, for example below 0.05 at 95% confidence.",
      "The likelihood-ratio test compares the model with one that has no predictor. It is usually more reliable than the Wald test in small samples.",
      "The odds ratio depends on the units of the predictor. Rescale it, for example age in decades rather than years, to report a more meaningful unit.",
      "With one predictor the estimate is unadjusted, and confounding can make it misleading. Adjust for confounders in a multivariable model.",
    ],
    alsoTools: ["odds-ratio-calculator", "simple-linear-regression", "chi-square-calculator", "epidemiology-2x2-table"],
    faqs: [
      { q: "What is simple logistic regression?", a: "A model for a binary outcome with one predictor. It models the log odds of the outcome as a straight-line function of the predictor: logit(p) = b0 + b1 x." },
      { q: "How do I interpret the odds ratio from logistic regression?", a: "It is the multiplicative change in the odds of the outcome for each one-unit increase in the predictor. Above 1 the odds rise; below 1 they fall. For a binary predictor coded 0 and 1, it is the odds ratio between the two groups." },
      { q: "What is perfect separation?", a: "When the predictor perfectly predicts the outcome, for example everyone above a certain age has the outcome and no one below it does. The maximum likelihood estimate does not exist, and the calculator reports the problem instead of a result." },
      { q: "How many events do I need?", a: "A common guide is at least 10 events of the less frequent outcome per predictor. With fewer, the estimates and confidence intervals are unstable." },
      { q: "How is the model fitted?", a: "By maximum likelihood with the Newton-Raphson method, the standard approach in statistical software. The calculator's coefficients and standard errors are tested against reference values from established statistical software." },
    ],
    guides: ["choosing-a-statistical-test", "understanding-p-values-and-confidence-intervals"],
  },
  {
    slug: "nonresponse-adjustment",
    tool: "nonresponse-adjustment",
    title: "Sample Size Adjustment for Non-Response and Dropout",
    description: "Free calculator to inflate a sample size for expected non-response, refusal or dropout using n / (1 - r), with the working shown for your protocol.",
    h1: "Sample Size Adjustment for Non-Response and Dropout",
    lead: "Increase a calculated sample size so that enough participants remain after refusals, non-response and loss to follow-up. Enter the number you need to analyse and the proportion you expect to lose; the calculator divides by one minus that proportion and rounds up.",
    whenToUse: [
      "You have calculated the sample size you need to analyse and must decide how many people to approach or recruit.",
      "You expect some people to refuse, not respond to a survey, or be lost to follow-up in a cohort or trial.",
      "You need a clear sentence for your protocol or ethics application explaining the adjustment.",
    ],
    steps: [
      "Calculate the analysable sample size first, with the sample size calculator for your design.",
      "Estimate the proportion you expect to lose from earlier studies in a similar population and setting. Enter it as a proportion, for example 0.10 for 10%.",
      "Select Calculate to get the number to recruit, rounded up.",
      "Copy the methods sentence and state where your non-response estimate came from.",
    ],
    interpret: [
      "Divide, do not multiply. To keep 300 participants with 10% loss, recruit 300 / 0.90 = 333.3, rounded up to 334. Multiplying by 1.10 gives 330, and after losing 10% only 297 remain.",
      "The adjustment keeps the numbers up but does not remove bias. If the people who drop out differ from those who stay, the results can still be biased, so plan to reduce dropout and to compare responders with non-responders.",
      "For a cluster survey, apply the design effect first and the non-response adjustment last.",
      "Be realistic. An optimistic non-response estimate leaves the study short of participants; an inflated one wastes time and money.",
    ],
    alsoTools: ["sample-size-calculator", "design-effect", "finite-population-correction", "sample-size-two-means", "sample-size-cohort"],
    faqs: [
      { q: "How do I adjust a sample size for non-response?", a: "Divide the required sample size by one minus the expected non-response rate: n_adjusted = n / (1 - r). With n = 300 and r = 0.10, recruit 300 / 0.90 = 333.3, which rounds up to 334." },
      { q: "Why not just add 10%?", a: "Adding 10%, that is multiplying by 1.10, under-corrects. Of 330 people recruited, a 10% loss leaves 297, short of the 300 you need. Dividing by 0.90 gives enough." },
      { q: "What non-response rate should I assume?", a: "Use the rate seen in similar studies in the same population and setting. Without such data many protocols assume 10% to 20%, but a value from comparable studies is better. State your source." },
      { q: "Does a larger sample fix bias from dropout?", a: "No. It keeps the number of analysable participants up, but if those who drop out differ from those who stay, bias remains. Reduce dropout where you can and compare those lost with those followed up." },
      { q: "In what order should I apply the design effect and the non-response adjustment?", a: "Calculate the sample size for a simple random sample, multiply by the design effect, apply the finite population correction if the population is small, and adjust for non-response last." },
    ],
    guides: ["how-to-calculate-sample-size", "how-to-write-a-research-protocol"],
  },
  {
    slug: "sample-size-paired-means",
    tool: "sample-size-paired-means",
    title: "Sample Size for Paired Means (Before and After Studies)",
    description: "Free sample size calculator for paired data, such as before and after measurements or matched pairs, from the mean difference and the SD of the differences.",
    h1: "Sample Size for Paired Means",
    lead: "Work out how many pairs you need to detect a mean difference in paired data, such as the same participants measured before and after an intervention, or matched pairs. The calculator uses the expected mean difference and the standard deviation of the within-pair differences, and can allow for dropout.",
    whenToUse: [
      "Each participant is measured twice, for example before and after treatment, and the analysis will be a paired t-test.",
      "Participants are matched in pairs, such as twins or patients matched on age and sex, and you will compare the members of each pair.",
      "You know, or can estimate, the standard deviation of the differences within pairs.",
    ],
    steps: [
      "Enter the mean difference you want to detect: the smallest change that would matter in practice.",
      "Enter the standard deviation of the paired differences, not of the raw measurements. Take it from a pilot study or earlier work.",
      "Set the confidence level, the power and, if you expect it, the dropout rate.",
      "Select Calculate and report the number of pairs, with and without the dropout allowance.",
    ],
    interpret: [
      "When the two measurements are strongly correlated, the SD of the differences is smaller than the SD of each measurement. That is why paired designs need fewer participants than two independent groups.",
      "If you know only the SD of each measurement and their correlation rho, the SD of the differences is SD x sqrt(2(1 - rho)) when both measurements have the same SD.",
      "The formula uses the normal approximation. With fewer than about 30 pairs the result can be slightly too small, so add one or two pairs or check with software that uses the t distribution.",
      "The result is the number of pairs. In a before-and-after study that is the number of participants; in a matched design each pair has two participants.",
    ],
    alsoTools: ["paired-t-test", "sample-size-pre-post", "sample-size-two-means", "sample-size-repeated-measures", "nonresponse-adjustment"],
    faqs: [
      { q: "How do I calculate the sample size for a paired t-test?", a: "n = ((Z(alpha/2) + Z(beta)) x SD_diff / delta)^2, where delta is the mean difference to detect and SD_diff is the standard deviation of the paired differences. With delta = 3, SD_diff = 8, 95% confidence and 80% power, n = ((1.96 + 0.84) x 8 / 3)^2 = 55.8, so 56 pairs." },
      { q: "What is the SD of the differences?", a: "The standard deviation of the values you get by subtracting one measurement from the other in each pair. It is not the same as the SD of the measurements themselves." },
      { q: "What if I only know the SD of each measurement?", a: "You also need the correlation between the two measurements. When both have the same SD, SD_diff = SD x sqrt(2(1 - rho)). With SD = 10 and rho = 0.6, SD_diff = 10 x sqrt(0.8) = 8.94." },
      { q: "Should I use this or the two-group calculator?", a: "Use this one when the same participants or matched pairs give both measurements. Use the two-means calculator for two independent groups, and the pre-post calculator when two groups are each measured at baseline and follow-up." },
      { q: "How do I allow for dropout?", a: "Enter the expected dropout rate. The calculator divides the number of pairs by one minus the rate and rounds up." },
    ],
    guides: ["how-to-calculate-sample-size"],
  },
  // Added December 2026, second round: pages within reach of the first page of results that still had the short
  // default text. Titles are the ones already live (set on 5 December), so each page keeps the title it is ranking with.
  {
    slug: "sample-size-two-proportions",
    tool: "sample-size-two-proportions",
    title: "Sample Size Calculator for Two Proportions",
    description: "Free sample size calculator for comparing two proportions (Fleiss formula), with power, unequal groups and dropout, a worked example and a methods text.",
    h1: "Sample Size for Two Proportions",
    lead: "Work out how many participants each group needs to detect a difference between two proportions, such as the percentage cured with a new treatment against standard care. The calculator uses the Fleiss formula without continuity correction and allows for unequal groups and dropout.",
    whenToUse: [
      "A randomised trial or comparative study whose primary outcome is yes or no: cured or not, infected or not, attended or not.",
      "A comparison of a proportion between two independent groups, such as two districts or two types of health facility.",
      "You need the sample size for a protocol, grant or ethics application and can state the proportion you expect in each group.",
    ],
    steps: [
      "Enter the proportion with the outcome you expect in group 1, for example 0.40 for 40%.",
      "Enter the proportion you expect in group 2. The difference between the two is the smallest effect the study will be able to detect, so base it on what would matter in practice, not on what you hope to find.",
      "Keep 95% confidence and 80% power unless your protocol states otherwise. Confirmatory trials often use 90% power.",
      "Set the allocation ratio if the groups will be unequal (2 means twice as many in group 2), and the dropout or non-response you expect.",
      "Select Calculate and report the number per group, the total, and every input with its source.",
    ],
    interpret: [
      "The result is the number per group that gives the stated power if the true proportions are the ones you entered. If the real difference is smaller, the study will have less power.",
      "The same absolute difference needs more participants when the proportions are near 50% than when they are near 0% or 100%, because a yes or no outcome varies most at 50%.",
      "Halving the difference roughly quadruples the sample size, so small differences are expensive to detect.",
      "The formula assumes individuals are sampled or randomised independently. If whole clusters such as villages or schools are randomised, use the cluster randomised trial calculator.",
      "Software that applies a continuity correction or an exact test gives somewhat larger numbers, mainly when samples are small.",
    ],
    alsoTools: ["statistical-power-calculator", "sample-size-cohort", "sample-size-case-control", "sample-size-cluster-trial", "nonresponse-adjustment", "chi-square-calculator"],
    faqs: [
      { q: "What is the sample size formula for two proportions?", a: "Per group, n = [Z(α/2) × √(2 p̄ (1 - p̄)) + Z(β) × √(p1 (1 - p1) + p2 (1 - p2))]² / (p1 - p2)², where p̄ is the average of the two proportions. With 95% confidence and 80% power, Z(α/2) = 1.96 and Z(β) = 0.84. This is the Fleiss formula for equal groups, without continuity correction." },
      { q: "How do I choose the two proportions?", a: "Take the proportion in the control or comparison group from a published study, a pilot or routine data in a similar setting. Set the other to the smallest change that would alter practice, and report the source of both." },
      { q: "What power should I use?", a: "80% is the usual minimum and 90% is common for confirmatory trials. Moving from 80% to 90% power adds roughly a third to the sample size." },
      { q: "How does unequal allocation change the sample size?", a: "With k participants in group 2 for each one in group 1, group 1 needs fewer people but the total rises. A 2:1 ratio needs about 10 to 15% more participants in total than equal groups for the same power: 336 instead of 304 with the starting numbers." },
      { q: "Should I add participants for dropout?", a: "Yes. Enter the expected dropout or non-response and the calculator divides each group by (1 - rate) and rounds up. With 152 per group and 10% dropout, recruit 169 per group, 338 in total." },
      { q: "Can I use this for a case-control study?", a: "Not directly. In a case-control study the groups are defined by the outcome, and the comparison is of the proportion exposed among cases and controls. Use the case-control calculator, which works from the odds ratio you expect." },
    ],
    guides: ["how-to-calculate-sample-size"],
    formulaName: "Sample size formula for two proportions",
    example: {
      title: "Sample size for two proportions: worked example",
      formula: "n per group = [Z(α/2) √(2 p̄ (1 - p̄)) + Z(β) √(p1 (1 - p1) + p2 (1 - p2))]² / (p1 - p2)²",
      setup: "A trial expects 40% of patients on standard care to have a poor outcome and wants to detect a fall to 25% with a new treatment, with 95% confidence, 80% power, equal groups and 10% dropout. Apart from the dropout, these are the numbers the calculator opens with.",
      steps: [
        "p1 = 0.40 and p2 = 0.25, so p̄ = (0.40 + 0.25) / 2 = 0.325 and p1 - p2 = 0.15.",
        "Z(α/2) = 1.96 and Z(β) = 0.8416.",
        "First term: 1.96 × √(2 × 0.325 × 0.675) = 1.96 × 0.6624 = 1.2983.",
        "Second term: 0.8416 × √(0.40 × 0.60 + 0.25 × 0.75) = 0.8416 × 0.6538 = 0.5503.",
        "n = (1.2983 + 0.5503)² / 0.15² = 3.4173 / 0.0225 = 151.9, rounded up to 152 per group.",
        "Dropout of 10%: 152 / 0.90 = 168.9, rounded up to 169 per group.",
      ],
      result: "Recruit 169 participants per group, 338 in total, to analyse 152 per group.",
      inputs: { nonresponse: "0.1" },
      check: ["151.8689", "169", "338"],
    },
  },
  {
    slug: "statistical-power-two-means",
    tool: "statistical-power-two-means",
    title: "Power Calculator for Comparing Two Means",
    description: "Free power calculator for two means: enter the group size, the difference and the standard deviation to see the power of a two-sample t-test comparison.",
    h1: "Power Calculator for Two Means",
    lead: "Find the power a study has to detect a difference between two group means when the number of participants is already fixed, for example by a budget, a registry or a rare condition. Enter the group size, the difference that matters and the standard deviation of the outcome.",
    whenToUse: [
      "Recruitment is limited and you need to show reviewers or an ethics committee what power the available participants give.",
      "You want to compare several possible sample sizes or differences before settling on a design.",
      "A grant or protocol asks for the power of a secondary comparison of means, alongside the sample size for the primary outcome.",
    ],
    steps: [
      "Enter the number of participants in group 1 who will contribute to the analysis, after expected dropout.",
      "Enter the difference in means you want to detect, in the outcome's own units, and the standard deviation of the outcome from earlier studies or a pilot.",
      "Set the allocation ratio if group 2 will be larger or smaller than group 1.",
      "Keep the 95% confidence level (a two-sided alpha of 0.05) unless your protocol uses another.",
      "Select Calculate and report the power together with the difference, the standard deviation and their sources.",
    ],
    interpret: [
      "Power is the chance that the study gives a statistically significant result if the true difference is the one you entered. 80% power means a 1 in 5 chance of missing a real difference of that size.",
      "What drives power is the standardised difference, the difference divided by the standard deviation. A difference of 5 with a standard deviation of 10 is half a standard deviation, a moderate effect.",
      "If the power is below 80%, consider a larger sample, a more precise outcome measure, or adjusting for a baseline measurement of the outcome, which reduces the variability that matters.",
      "Do not calculate power after the study from the difference you observed. It adds nothing to the p-value and the confidence interval.",
    ],
    alsoTools: ["sample-size-two-means", "statistical-power-calculator", "effect-size", "two-sample-t-test", "sample-size-pre-post"],
    faqs: [
      { q: "How do you calculate the power for comparing two means?", a: "Power = Φ(|difference| / (SD × √(1/n1 + 1/n2)) - Z(α/2)), where Φ is the standard normal distribution function and Z(α/2) = 1.96 for a two-sided alpha of 0.05. The calculator uses this normal approximation, which is close to the exact t-test power except in very small samples." },
      { q: "What is a good level of power?", a: "At least 80% is the usual standard, and 90% is common for confirmatory trials. Below 80% a non-significant result is hard to interpret, because a real difference could easily have been missed." },
      { q: "How many participants do I need for 80% or 90% power?", a: "Use the sample size calculator for two means, which works backwards from the power you want. For a difference of half a standard deviation it gives 63 per group for 80% power and 85 per group for 90% power." },
      { q: "Do unequal groups reduce power?", a: "For the same total number of participants, yes: power is highest with equal groups. A 2:1 ratio needs about 10 to 15% more participants in total for the same power." },
      { q: "Can I use this to explain a non-significant result?", a: "No. Power calculated from the observed difference only restates the p-value. To show what the study could rule out, report the confidence interval for the difference." },
    ],
    guides: ["how-to-calculate-sample-size", "understanding-p-values-and-confidence-intervals"],
    formulaName: "Power formula for two means",
    example: {
      title: "Power for two means: worked example",
      formula: "Power = Φ( |Δ| / (SD × √(1/n1 + 1/n2)) - Z(α/2) )",
      setup: "A study can enrol only 40 participants per group. It aims to detect a difference of 5 units in an outcome whose standard deviation is 10, with a two-sided alpha of 0.05.",
      steps: [
        "Standard error of the difference: 10 × √(1/40 + 1/40) = 10 × 0.2236 = 2.236.",
        "Difference in standard errors: 5 / 2.236 = 2.236.",
        "Subtract Z(α/2) = 1.96: 2.236 - 1.96 = 0.276.",
        "Power = Φ(0.276) = 0.609, or 60.9%.",
      ],
      result: "With 40 per group the study has only 60.9% power, well below the usual 80%. With 64 per group, the number the calculator opens with, power rises to 80.7%.",
      inputs: { n1: "40" },
      check: ["60.9%", "0.2761"],
    },
  },
  {
    slug: "sample-size-cohort",
    tool: "sample-size-cohort",
    title: "Sample Size Calculator for Cohort Studies",
    description: "Free cohort study sample size calculator: exposed and unexposed participants needed to detect a relative risk, from the baseline risk, power and dropout.",
    h1: "Sample Size Calculator for Cohort Studies",
    lead: "Work out how many exposed and unexposed participants a cohort study needs to detect a given relative risk. Enter the risk of the outcome in the unexposed, the relative risk worth detecting, the ratio of unexposed to exposed participants, and the loss to follow-up you expect.",
    whenToUse: [
      "A prospective or retrospective cohort study that compares the risk of an outcome between exposed and unexposed people over a fixed follow-up period.",
      "You can estimate the risk of the outcome in the unexposed from published studies, registers or routine data.",
      "The exposure is common enough to recruit exposed people directly. If the outcome is rare, a case-control study may need far fewer participants.",
    ],
    steps: [
      "Enter the risk of the outcome in the unexposed over the follow-up period, as a proportion (0.10 for 10%).",
      "Enter the smallest relative risk that would matter, for example 2 for a doubling of risk or 0.5 for a halving.",
      "Enter how many unexposed participants you will have for each exposed one. Use 1 for equal groups.",
      "Keep 95% confidence and 80% power unless your protocol states otherwise, and enter the loss to follow-up you expect.",
      "Select Calculate and report the numbers of exposed and unexposed participants with every input and its source.",
    ],
    interpret: [
      "The calculator turns the relative risk into the risk in the exposed (relative risk × baseline risk) and then compares the two proportions with the Fleiss formula.",
      "Rare outcomes need large cohorts. With a baseline risk of 1% instead of 10%, detecting the same relative risk of 2 takes more than ten times as many people.",
      "The result assumes everyone is followed for the same period and the outcome is recorded for all. When follow-up varies, plan with person-time or survival methods.",
      "Confounding is not part of the calculation. If you will adjust for several confounders, the effective sample size is smaller, so consider a margin.",
    ],
    alsoTools: ["relative-risk-calculator", "sample-size-two-proportions", "sample-size-case-control", "sample-size-survival", "incidence-rate-calculator", "nonresponse-adjustment"],
    faqs: [
      { q: "How do you calculate the sample size for a cohort study?", a: "Turn the relative risk you want to detect into the risk in the exposed, p1 = RR × p0, and compare p1 with the risk in the unexposed, p0, using the two-proportion formula. With p0 = 0.10, RR = 2, 95% confidence and 80% power, that gives 199 exposed and 199 unexposed participants." },
      { q: "Where do I get the risk in the unexposed?", a: "From a published cohort in a similar population, from routine or registry data, or from a pilot. Use the risk over the same follow-up period as your study and state the source in the protocol." },
      { q: "Should I use a cohort or a case-control design?", a: "A cohort suits a common outcome or a rare exposure, and gives risks and relative risks directly. A case-control study suits a rare outcome, because it starts from people who already have it, and usually needs far fewer participants." },
      { q: "How do I allow for loss to follow-up?", a: "Enter the expected loss as the dropout rate. Each group is divided by (1 - rate) and rounded up: with 15% loss, 199 becomes 235 per group." },
      { q: "Can the relative risk be below 1?", a: "Yes. For a protective exposure enter a relative risk below 1, such as 0.5. The risk in the exposed is then lower than in the unexposed, and the calculation is otherwise the same." },
    ],
    guides: ["how-to-calculate-sample-size", "how-to-choose-a-study-design"],
    formulaName: "Cohort study sample size formula",
    example: {
      title: "Cohort study sample size: worked example",
      formula: "p1 = RR × p0, then n per group = [Z(α/2) √(2 p̄ (1 - p̄)) + Z(β) √(p1 (1 - p1) + p0 (1 - p0))]² / (p1 - p0)²",
      setup: "A cohort study expects 10% of unexposed people to develop the outcome during follow-up and wants to detect a doubling of risk among the exposed, with equal groups, 95% confidence, 80% power and 15% loss to follow-up.",
      steps: [
        "Risk in the exposed: p1 = 2 × 0.10 = 0.20.",
        "Average risk: p̄ = (0.20 + 0.10) / 2 = 0.15. Difference: 0.20 - 0.10 = 0.10.",
        "n = [1.96 × √(2 × 0.15 × 0.85) + 0.8416 × √(0.20 × 0.80 + 0.10 × 0.90)]² / 0.10² = (0.9898 + 0.4208)² / 0.01 = 199.0, so 199 per group.",
        "Loss to follow-up of 15%: 199 / 0.85 = 234.1, rounded up to 235 per group.",
      ],
      result: "Recruit 235 exposed and 235 unexposed participants, 470 in total.",
      inputs: { nonresponse: "0.15" },
      check: ["198.9634", "235", "470"],
    },
  },
  {
    slug: "sample-size-diagnostic-accuracy",
    tool: "sample-size-diagnostic-accuracy",
    title: "Sample Size for Diagnostic Accuracy Studies",
    description: "Free sample size calculator for diagnostic accuracy studies (Buderer method): participants needed to estimate sensitivity and specificity to a set precision.",
    h1: "Sample Size for Diagnostic Accuracy Studies",
    lead: "Work out how many participants a diagnostic accuracy study needs to estimate a test's sensitivity and specificity to a chosen precision. The calculation uses Buderer's method, which accounts for the prevalence of the disease, because sensitivity can only be estimated from people who have it.",
    whenToUse: [
      "You are evaluating a test, such as a rapid test, a clinical score or an imaging sign, against a reference standard.",
      "The aim is to estimate sensitivity and specificity with confidence intervals of a stated width, rather than to test a hypothesis.",
      "Participants are recruited consecutively or at random from the people the test is meant for, so the number with the disease is not fixed in advance.",
    ],
    steps: [
      "Enter the sensitivity and specificity you expect, from earlier studies or a pilot. If unsure, a value nearer 0.5 is the cautious choice because it gives a larger sample.",
      "Enter the precision: the half-width of the confidence interval you want. 0.05 means the estimate should be within 5 percentage points either way.",
      "Enter the prevalence of the disease among the people you will recruit, not in the general population.",
      "Keep 95% confidence unless your protocol states otherwise, and enter the proportion you expect to lose, for example those without a reference standard result.",
      "Select Calculate. The larger of the numbers needed for sensitivity and for specificity is the sample size.",
    ],
    interpret: [
      "The calculator first works out how many people with the disease are needed for sensitivity, and how many without it for specificity, then divides by the prevalence (or by 1 minus the prevalence) to get the number to recruit.",
      "When the disease is uncommon among those recruited, sensitivity drives the sample size, because most participants will not have the disease.",
      "If the number is too large, consider recruiting where the disease is more common, such as referral clinics, or accepting a wider interval. Recruiting cases and non-cases separately needs a different calculation and can overstate accuracy.",
      "The method aims at precision. It does not test whether one test is more accurate than another; that needs a comparative design.",
    ],
    alsoTools: ["diagnostic-accuracy-calculator", "sample-size-calculator", "prevalence-calculator", "nonresponse-adjustment"],
    faqs: [
      { q: "What is the Buderer formula for diagnostic accuracy sample size?", a: "For sensitivity, n = Z² × Se × (1 - Se) / (d² × prevalence). For specificity, n = Z² × Sp × (1 - Sp) / (d² × (1 - prevalence)). Se and Sp are the expected sensitivity and specificity, d is the precision and Z is 1.96 for 95% confidence. The larger result is the sample size (Buderer, 1996)." },
      { q: "Which prevalence should I use?", a: "The proportion with the disease among the people you will actually recruit, for example patients referred with symptoms. This is often much higher than in the general population." },
      { q: "Why is the sample size so large when the disease is rare?", a: "Sensitivity is estimated only from people who have the disease. If 5% of participants have it, you must recruit 20 people for each person with the disease you need." },
      { q: "What precision should I choose?", a: "A half-width of 0.05 to 0.10 is common. Halving the half-width roughly quadruples the sample size, so choose the widest interval that would still be useful for the decision the test supports." },
      { q: "Does this apply to studies that compare two tests?", a: "No. Comparing the accuracy of two tests in the same people needs a calculation for paired proportions. Plan that design with a statistician." },
    ],
    guides: ["how-to-calculate-sample-size"],
    formulaName: "Buderer formula for sensitivity and specificity",
    example: {
      title: "Diagnostic accuracy sample size: worked example",
      formula: "n(Se) = Z² Se (1 - Se) / (d² × prevalence)    n(Sp) = Z² Sp (1 - Sp) / (d² × (1 - prevalence))",
      setup: "A study expects a sensitivity of 0.90 and a specificity of 0.85, wants each estimated within ±0.05 with 95% confidence, and expects 20% of recruited patients to have the disease. About 10% may have no reference standard result. Apart from the 10%, these are the numbers the calculator opens with.",
      steps: [
        "People with the disease needed for sensitivity: 1.96² × 0.90 × 0.10 / 0.05² = 3.8415 × 0.09 / 0.0025 = 138.3.",
        "People without the disease needed for specificity: 3.8415 × 0.85 × 0.15 / 0.0025 = 195.9.",
        "Total to recruit for sensitivity: 138.3 / 0.20 = 691.5. For specificity: 195.9 / 0.80 = 244.9.",
        "The larger, 691.5, governs. Allowing for 10% loss: 691.5 / 0.90 = 768.3, rounded up to 769.",
      ],
      result: "Recruit 769 participants. About 138 of those analysed will have the disease, enough to estimate sensitivity within ±0.05.",
      inputs: { nonresponse: "0.1" },
      check: ["138.2925", "195.9144", "691.4626", "769"],
    },
  },
  {
    slug: "research-question-builder",
    tool: "research-question-builder",
    title: "PICO Research Question Builder (PICOT, PECO)",
    description: "Free PICO research question builder: turn population, intervention, comparison and outcome into a clear question, objectives and hypotheses.",
    h1: "PICO Research Question Builder",
    lead: "Build a focused research question from its parts: population, intervention or exposure, comparison and outcome. The builder writes the question, a primary objective, specific objectives, null and alternative hypotheses and the study variables, and flags vague wording before you put it in your protocol.",
    whenToUse: [
      "You are starting a protocol, proposal or dissertation and need a research question that a supervisor or ethics committee will accept as specific and answerable.",
      "Your question is about the effect of an intervention (PICO, or PICOT with a time frame) or of an exposure or risk factor (PECO).",
      "You want objectives and hypotheses worded the same way as the question, so the protocol is consistent from the title to the analysis plan.",
    ],
    steps: [
      "Choose the framework: PICO for an intervention, PICOT if the time to the outcome matters, PECO for an exposure or risk factor.",
      "Describe the population with age, condition and setting. 'Adults' is too broad; 'adults aged 18 to 65 years with type 2 diabetes attending district clinics' can be studied.",
      "Enter the intervention or exposure, what it is compared with, and one primary outcome that can be measured.",
      "Add the setting, the time frame for PICOT, and the covariates you will consider.",
      "Select Build, read the wording check and edit the parts until no warnings remain. Then copy the result or add it to your protocol.",
    ],
    interpret: [
      "The question, objectives and hypotheses come from fixed templates, so they are consistent but plain. Edit them for style and keep the meaning.",
      "The wording check flags common problems: vague terms, a missing comparison, more than one outcome in a single question, and a missing setting or time frame.",
      "A good question must also be feasible, interesting, novel, ethical and relevant (the FINER criteria). The builder cannot judge those; your supervisor and the literature can.",
      "Descriptive questions, such as the prevalence of a condition, and qualitative questions often do not fit PICO. Write those directly, and use the Study Design Assistant to choose the design.",
    ],
    alsoTools: ["study-design-assistant", "variables-and-definitions-builder", "statistical-analysis-plan-generator", "sample-size-calculator", "questionnaire-builder"],
    faqs: [
      { q: "What is PICO?", a: "PICO stands for Population, Intervention, Comparison and Outcome. Naming each part makes a clinical or public health question specific enough to answer and to search the literature for (Richardson et al., 1995)." },
      { q: "What is the difference between PICO, PICOT and PECO?", a: "PICOT adds a time frame, such as 12 months of follow-up. PECO replaces the intervention with an exposure, for questions about risk factors that the researcher does not assign, such as smoking or air pollution (Morgan et al., 2018)." },
      { q: "How do I write objectives and hypotheses from the question?", a: "The primary objective restates the question as an aim, specific objectives break it into measurable steps, and the null hypothesis states that there is no effect or association. The builder writes all three from the same parts so they match." },
      { q: "Does the builder use AI?", a: "No. It uses fixed templates and wording rules that run in your browser. Nothing you type is sent to an AI service." },
      { q: "What makes a research question good?", a: "It is specific about who, what and compared with what, has one primary outcome that can be measured, and meets the FINER criteria: feasible, interesting, novel, ethical and relevant (Hulley et al.)." },
    ],
    guides: ["how-to-write-a-research-protocol", "how-to-choose-a-study-design"],
    example: {
      title: "PICO research question: worked example",
      formula: "Among [population] in [setting], what is the effect of [intervention] compared with [comparison] on [outcome]?",
      setup: "A team plans a study of vitamin A for young children seen at a referral hospital in Kampala. These are the entries the builder opens with.",
      steps: [
        "Population (P): children aged 6 to 59 months attending outpatient clinics.",
        "Intervention (I): vitamin A supplementation.",
        "Comparison (C): no supplementation.",
        "Outcome (O): incidence of severe diarrhoea, recorded as yes or no.",
        "Setting: Mulago National Referral Hospital, Kampala.",
      ],
      result: "The builder writes: Among children aged 6 to 59 months attending outpatient clinics in Mulago National Referral Hospital, Kampala, what is the effect of vitamin A supplementation compared with no supplementation on incidence of severe diarrhoea? It also writes the matching primary objective, three specific objectives and the null and alternative hypotheses.",
      inputs: {},
      check: ["Among children aged 6 to 59 months attending outpatient clinics in Mulago National Referral Hospital, Kampala, what is the effect of vitamin A supplementation compared with no supplementation on incidence of severe diarrhoea?", "Null hypothesis (H0)"],
    },
  },
  {
    slug: "sampling-strategy-assistant",
    tool: "sampling-strategy-assistant",
    title: "Sampling Strategy Assistant for Research",
    description: "Choose a sampling method for your study, such as simple random, stratified, cluster, multistage or purposive sampling, with steps, biases and methods text.",
    h1: "Sampling Strategy Assistant",
    lead: "Answer five questions about your aim and your population and get a recommended sampling method with the reasons, the steps to carry it out, the biases to watch for and a paragraph for the methods section of your protocol.",
    whenToUse: [
      "You are writing the methods section of a protocol or proposal and need to choose and justify a sampling technique.",
      "You are unsure whether your study needs probability sampling, or whether a consecutive or purposive sample is acceptable for its aim.",
      "You have no list of individuals, only of villages, schools or wards, and need a cluster or multistage design.",
    ],
    steps: [
      "Choose the purpose: estimating a prevalence or mean, comparing groups, or exploring experiences in a qualitative study.",
      "Say whether the results must represent a wider population, and whether you have a complete list of eligible people (a sampling frame).",
      "Say whether the population has subgroups that matter, such as regions or age bands, and whether it is compact or spread over a wide area.",
      "Describe the population and enter the planned sample size if you know it.",
      "Select Build and read the recommendation, the alternatives, the steps and the likely biases. Then follow the links to the sample size tools.",
    ],
    interpret: [
      "Probability methods (simple random, systematic, stratified, cluster and multistage sampling) let you generalise to the population with a known margin of error. They need a sampling frame of people or of clusters.",
      "Cluster and multistage samples are cheaper to collect over a wide area but less precise. Multiply the sample size by the design effect to make up for it.",
      "Consecutive and convenience samples are acceptable when the results only need to apply to the setting, such as an audit in one hospital, but state this as a limitation.",
      "Purposive sampling is usual in qualitative studies, where the aim is depth of understanding rather than an estimate. The number of participants there is guided by saturation, not by a formula.",
    ],
    alsoTools: ["sample-size-calculator", "design-effect", "nonresponse-adjustment", "study-design-assistant", "finite-population-correction"],
    faqs: [
      { q: "What are the main sampling techniques in research?", a: "Probability methods: simple random, systematic, stratified, cluster and multistage sampling, in which everyone has a known chance of selection. Non-probability methods: consecutive, convenience, purposive and snowball sampling, in which selection depends on access or judgement." },
      { q: "When should I use stratified sampling?", a: "When the population has subgroups that differ in the outcome or that you want to report separately, such as urban and rural districts, and you have a list of people within each. Sampling within each subgroup guarantees that every one is represented." },
      { q: "What is the difference between cluster and multistage sampling?", a: "Cluster sampling selects whole groups, such as villages, and includes everyone in them. Multistage sampling selects in steps: for example districts, then villages, then households, then one person per household." },
      { q: "Is convenience sampling acceptable?", a: "Only when the results do not need to represent a wider population, or for pilot work. State it as a limitation, because people who are easy to reach often differ from those who are not." },
      { q: "Does the sampling method change the sample size?", a: "Yes. Cluster and multistage samples need more participants than a simple random sample for the same precision. Multiply by the design effect, 1 + (m - 1) × ICC, and allow for non-response." },
    ],
    guides: ["how-to-calculate-sample-size", "how-to-write-a-research-protocol"],
    example: {
      title: "Choosing a sampling method: worked example",
      formula: "No list of individuals, and a population spread over a wide area: multistage cluster sampling",
      setup: "A survey will estimate a prevalence among women aged 15 to 49 years in Kampala district. The results must represent the district, there is no list of eligible women, only of parishes and villages, and the population is spread over a wide area.",
      steps: [
        "Answers: estimate a prevalence; results must be representative; no sampling frame of individuals; fairly uniform population; spread over a wide area.",
        "Recommendation: multistage cluster sampling. Areas are selected first, then households, then people.",
        "Steps: randomly select larger units, then smaller ones within them; list the households in the selected areas and select them randomly or systematically; choose one respondent per household by a fixed rule such as a Kish grid.",
        "Next: inflate the sample size by the design effect, allow for non-response, and weight the analysis.",
      ],
      result: "The assistant also writes a methods paragraph and links to the design effect and non-response calculators. Its alternative, single-stage cluster sampling, is simpler if every cluster can be listed and everyone in the selected clusters visited.",
      inputs: { frame: "no", spread: "scattered" },
      check: ["Multistage cluster sampling", "Kish grid", "Design effect for clustering"],
    },
  },
];

/**
 * Search titles for calculator pages that have no full landing content above. They name the task the way people search for it
 * ("... Calculator") instead of the short in-app name. `h1` replaces the visible heading where the in-app name would mislead.
 */
export const TOOL_TITLES: Record<string, { title: string; h1?: string }> = {
  "sample-size-mean": { title: "Sample Size Calculator for a Single Mean" },
  "sample-size-two-means": { title: "Sample Size Calculator for Comparing Two Means" },
  "sample-size-case-control": { title: "Sample Size Calculator for Case-Control Studies" },
  "sample-size-matched-case-control": { title: "Sample Size for Matched Case-Control Studies (1:M)" },
  // The in-app name ("Diagnostic Accuracy: Sensitivity and Specificity") competed with the diagnostic accuracy calculator in search.
  "sample-size-repeated-measures": { title: "Sample Size Calculator for Repeated Measures" },
  "sample-size-survival": { title: "Sample Size for Survival Analysis (Log-Rank Test)" },
  "finite-population-correction": { title: "Finite Population Correction Calculator" },
  "effect-size": { title: "Effect Size Calculator: Cohen's d, Hedges' g, Cohen's h" },
  "descriptive-statistics": { title: "Descriptive Statistics Calculator: Mean, SD, Median" },
  "confidence-interval-mean": { title: "Confidence Interval for a Mean Calculator" },
  "confidence-interval-proportion": { title: "Confidence Interval for a Proportion (Wilson, Exact)" },
  "one-sample-t-test": { title: "One-Sample t-Test Calculator" },
  "paired-t-test": { title: "Paired t-Test Calculator with Steps" },
  "fishers-exact-test": { title: "Fisher's Exact Test Calculator (2x2 Table)" },
  "one-way-anova": { title: "One-Way ANOVA Calculator" },
  "anova-post-hoc-tukey": { title: "Tukey Post-Hoc Test Calculator (Tukey-Kramer)" },
  "pearson-correlation": { title: "Pearson Correlation Coefficient Calculator" },
  "spearman-correlation": { title: "Spearman Rank Correlation Calculator (rho)" },
  "simple-linear-regression": { title: "Simple Linear Regression Calculator" },
  "missing-data-summary": { title: "Missing Data Summary Calculator" },
  "epidemiology-2x2-table": { title: "2x2 Table Calculator: Risk, Odds Ratio and NNT" },
  "risk-difference-calculator": { title: "Risk Difference and NNT Calculator" },
  "eligibility-criteria-builder": { title: "Inclusion and Exclusion Criteria Builder" },
  "variables-and-definitions-builder": { title: "Variables and Operational Definitions Builder" },
  "data-dictionary-builder": { title: "Data Dictionary Builder for Research Studies" },
  "research-timeline-builder": { title: "Research Project Timeline Builder" },
  "consent-ethics-template-builder": { title: "Informed Consent Form Template Builder" },
  "study-design-assistant": { title: "Study Design Assistant: Choose a Research Design" },
  "statistical-analysis-plan-generator": { title: "Statistical Analysis Plan (SAP) Generator" },
};

/** Meta description for a calculator page without landing content: its summary, then what the page offers, within 160 characters. */
export function toolDescription(summary: string): string {
  for (const tail of [" Free, no account needed. Shows the formula, step-by-step working, assumptions and references.", " Free, no account needed, with formula and steps.", " Free, no account needed."]) {
    if (summary.length + tail.length <= 160) return summary + tail;
  }
  return summary.length <= 160 ? summary : `${summary.slice(0, 157).replace(/\s+\S*$/, "")}...`;
}

const bySlug = new Map(SEO_PAGES.map((p) => [p.slug, p]));
export const getSeoPage = (publicSlug: string): SeoPage | undefined => bySlug.get(publicSlug);

/** Public slugs of every calculator page, used for static generation and the sitemap. */
export function allPublicToolSlugs(): string[] {
  const set = new Set<string>(CALCULATORS.map((c) => publicSlugFor(c.slug)));
  for (const p of SEO_PAGES) set.add(p.slug);
  return [...set];
}

/** The calculator that runs on a public page. */
export const toolForPublicSlug = (publicSlug: string): string => getSeoPage(publicSlug)?.tool ?? internalSlugFor(publicSlug);
