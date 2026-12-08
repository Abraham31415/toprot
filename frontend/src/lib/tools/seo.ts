import { CALCULATORS } from "./registry";
import { internalSlugFor, publicSlugFor } from "./aliases";

// Search-friendly landing content for the calculators people look for most. Everything here is plain text that appears on
// the page and in structured data, so it stays factual: no claim about a result that the calculator does not produce.
// Pages that have no entry here still get a full page (title, description, formula, assumptions, references).

export type Faq = { q: string; a: string };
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
    guides: ["understanding-p-values-and-confidence-intervals"],
  },
  {
    slug: "questionnaire-builder",
    tool: "questionnaire-builder",
    title: "Free Questionnaire Builder for Research Surveys",
    description: "Build a research questionnaire online with answer types, skip logic and wording checks. Export a printable form, a codebook and an XLSForm for KoBo or ODK.",
    h1: "Questionnaire Builder for Research",
    lead: "Write the questions for a survey or data collection form, choose how each one is answered and group them into sections. The builder numbers the questions, gives each a variable name and answer codes, flags common wording problems and exports a printable questionnaire, a codebook and an XLSForm.",
    whenToUse: [
      "You are drafting a data collection instrument for a survey, a cross-sectional study or a clinical audit.",
      "You plan to collect data on phones or tablets with KoBoToolbox or ODK and want a starting XLSForm.",
      "You want a codebook with variable names and answer codes before data collection starts, so data entry and analysis use the same codes.",
    ],
    steps: [
      "Add your questions, one per row, with a section name for each.",
      "Choose an answer type: choose one, choose all that apply, yes or no, a number, a 1 to 5 agreement scale, a date or free text. For choice questions, list the options separated by semicolons.",
      "Add skip logic where it is needed. To ask a question only when question 3 was answered Yes, write 3 = Yes.",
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
      { q: "Is the questionnaire builder free?", a: "Yes. It runs in your browser and needs no account. A free account is needed only to save the questions into a study protocol." },
      { q: "Can I use the questionnaire in KoBoToolbox or ODK?", a: "Yes. Download the XLSForm and import it into KoBoToolbox or ODK. Preview the form there and test the skip logic before collecting data." },
      { q: "What is a double-barrelled question?", a: "A question that asks about two things at once, such as 'Was the clinic clean and were the staff friendly?'. A respondent who agrees with one part and not the other cannot answer it. Split it into two questions." },
      { q: "What is a codebook?", a: "A list of every variable with its name, question text, type and answer codes. It keeps data entry, cleaning and analysis consistent, and it belongs with the protocol." },
      { q: "Does the builder check that my questionnaire is valid?", a: "No. It checks wording patterns only. A questionnaire still needs review by someone who knows the topic and a pilot test, and you should use a validated scale where one exists." },
    ],
    guides: ["how-to-write-a-research-protocol"],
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
];

/**
 * Search titles for calculator pages that have no full landing content above. They name the task the way people search for it
 * ("... Calculator") instead of the short in-app name. `h1` replaces the visible heading where the in-app name would mislead.
 */
export const TOOL_TITLES: Record<string, { title: string; h1?: string }> = {
  "sample-size-mean": { title: "Sample Size Calculator for a Single Mean" },
  "sample-size-two-proportions": { title: "Sample Size Calculator for Two Proportions" },
  "sample-size-two-means": { title: "Sample Size Calculator for Comparing Two Means" },
  "sample-size-case-control": { title: "Sample Size Calculator for Case-Control Studies" },
  "sample-size-matched-case-control": { title: "Sample Size for Matched Case-Control Studies (1:M)" },
  "sample-size-cohort": { title: "Sample Size Calculator for Cohort Studies" },
  // The in-app name ("Diagnostic Accuracy: Sensitivity and Specificity") competed with the diagnostic accuracy calculator in search.
  "sample-size-diagnostic-accuracy": { title: "Sample Size for Diagnostic Accuracy Studies", h1: "Sample Size for Diagnostic Accuracy Studies" },
  "sample-size-repeated-measures": { title: "Sample Size Calculator for Repeated Measures" },
  "sample-size-survival": { title: "Sample Size for Survival Analysis (Log-Rank Test)" },
  "statistical-power-two-means": { title: "Power Calculator for Comparing Two Means" },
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
  "research-question-builder": { title: "PICO Research Question Builder (PICOT, PECO)" },
  "eligibility-criteria-builder": { title: "Inclusion and Exclusion Criteria Builder" },
  "variables-and-definitions-builder": { title: "Variables and Operational Definitions Builder" },
  "data-dictionary-builder": { title: "Data Dictionary Builder for Research Studies" },
  "research-timeline-builder": { title: "Research Project Timeline Builder" },
  "consent-ethics-template-builder": { title: "Informed Consent Form Template Builder" },
  "study-design-assistant": { title: "Study Design Assistant: Choose a Research Design" },
  "sampling-strategy-assistant": { title: "Sampling Strategy Assistant for Research" },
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
