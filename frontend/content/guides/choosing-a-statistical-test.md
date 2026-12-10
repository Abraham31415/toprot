---
title: Choosing a statistical test
description: How to choose a statistical test from the type of outcome, the number of groups and whether data are paired, with a decision table and worked examples.
summary: The right test depends on what you measured, how many groups you compare and whether the observations are independent or paired. Three questions settle most choices.
category: biostatistics
status: in_review
author: ToProt editorial team (AI-assisted draft, not yet reviewed)
updatedOn: 2026-12-10
featured: false
keywords: [statistical test, which statistical test, choosing a statistical test, t-test, chi-square test, Fisher's exact test, ANOVA, Mann-Whitney test, correlation, regression]
tools: [two-sample-t-test, paired-t-test, one-way-anova, chi-square-calculator, fishers-exact-test, pearson-correlation, spearman-correlation, simple-linear-regression, simple-logistic-regression, statistical-analysis-plan-generator]
related: [understanding-p-values-and-confidence-intervals, how-to-calculate-sample-size]
sources:
  - citation: "Altman DG. Practical Statistics for Medical Research. London: Chapman and Hall; 1991."
    verified: false
    note: Checked by Claude (AI assistant) on 2026-12-08 against library catalogue records (London; New York: Chapman and Hall, 1991, 1st edition). Not checked against a copy of the book or by a person.
  - citation: "Bland M. An Introduction to Medical Statistics. 4th ed. Oxford: Oxford University Press; 2015."
    verified: false
    note: Checked by Claude (AI assistant) on 2026-12-08 against library catalogue records and the author's page (fourth edition, Oxford University Press, July 2015). Not checked against a copy of the book or by a person.
  - citation: "Agresti A. Categorical Data Analysis. 3rd ed. Hoboken: Wiley; 2013."
    verified: false
    note: Checked by Claude (AI assistant) on 2026-12-08 against library catalogue records and the author's book page (third edition, Wiley, Hoboken NJ, 2013). Not checked against a copy of the book or by a person.
  - citation: "Lumley T, Diehr P, Emerson S, Chen L. The importance of the normality assumption in large public health data sets. Annu Rev Public Health. 2002;23:151-169."
    doi: 10.1146/annurev.publhealth.23.100901.140546
    verified: false
    note: Added 2026-12-10. Cited for the robustness of the t-test to non-normal data in large samples. Checked by Claude (AI assistant) on 2026-12-10 with verify-dois: the Crossref record's title, journal, year and first author match. Not yet checked by a person.
  - citation: "Ruxton GD. The unequal variance t-test is an underused alternative to Student's t-test and the Mann-Whitney U test. Behav Ecol. 2006;17(4):688-690."
    doi: 10.1093/beheco/ark016
    verified: false
    note: Added 2026-12-10. Cited for using Welch's unequal variance t-test by default. Checked by Claude (AI assistant) on 2026-12-10 with verify-dois: the Crossref record's title, journal, year and first author match. Not yet checked by a person.
  - citation: "Cochran WG. Some methods for strengthening the common χ² tests. Biometrics. 1954;10(4):417-451."
    doi: 10.2307/3001616
    verified: false
    note: Added 2026-12-10. Cited for the expected-count rule for the chi-square test. Checked by Claude (AI assistant) on 2026-12-10 with verify-dois: the Crossref record's title, journal, year and first author match. Not yet checked by a person.
  - citation: "Bland JM, Altman DG. Multiple significance tests: the Bonferroni method. BMJ. 1995;310(6973):170."
    doi: 10.1136/bmj.310.6973.170
    verified: false
    note: Added 2026-12-10. Cited for the Bonferroni correction. Checked by Claude (AI assistant) on 2026-12-10 with verify-dois: the Crossref record's title, journal, year and first author match. Not yet checked by a person.
---

## Three questions decide most tests

Choosing a statistical test feels hard because there are so many of them, but for most studies three questions narrow the choice to one or two [1,2]:

1. **What type is the outcome?** A measurement on a scale (continuous, such as blood pressure), a category (binary such as cured or not, or several categories), an ordered score, or the time until an event.
2. **How many groups or measurements are compared?** Two, three or more, or none, when you are looking at the relationship between two variables.
3. **Are the observations independent or paired?** Two different groups of people are independent. The same people measured twice, or matched pairs such as twins or matched cases and controls, are paired.

Decide the test for each objective when you write the protocol and the analysis plan, before you see the data. Choosing after looking at the results, or trying several tests and reporting the one that gives the smallest p-value, makes the p-value meaningless.

## A decision table

The table lists the usual first choice for common situations. The tests in the second row do not assume a normal distribution and are used when a measurement is clearly skewed in a small sample, or when the outcome is an ordered score.

| Outcome | Two independent groups | Two paired measurements | Three or more groups | Relationship with a numeric variable |
|---|---|---|---|---|
| Continuous, roughly normal | Two-sample t-test (Welch) | Paired t-test | One-way ANOVA | Pearson correlation, linear regression |
| Continuous and skewed, or ordered | Mann-Whitney U test | Wilcoxon signed-rank test | Kruskal-Wallis test | Spearman rank correlation |
| Binary or categorical | Chi-square test, or Fisher's exact test for small counts | McNemar's test | Chi-square test on a larger table | Logistic regression |
| Time to an event | Log-rank test | Specialist methods | Log-rank test | Cox regression |

Two further situations need a different approach. When you need to adjust for confounders, the comparison becomes a regression model: linear regression for a continuous outcome, logistic regression for a binary one and Cox regression for time to an event. When the same people are measured at several time points, use methods for repeated measures and plan them with a statistician.

## Continuous outcomes

For two independent groups, the two-sample t-test compares the means. Use Welch's version, which does not assume that the two groups have the same variance. It loses almost nothing when the variances are equal and protects you when they are not, so it is a sensible default [5]. Student's version, with a pooled variance, is correct only when the variances really are similar.

For paired measurements, such as the same people before and after a programme, analyse the differences within each pair with the paired t-test. Pairing removes the variation between people, which usually makes the comparison much more precise (see the second worked example).

For three or more groups, one-way analysis of variance (ANOVA) tests whether any of the means differ. If it does, a post hoc procedure such as Tukey's compares the groups in pairs while controlling the overall error rate. Running separate t-tests for every pair inflates the chance of a false positive.

The t-test and ANOVA assume roughly normal data within each group, but this matters much less than is often taught. With moderate or large samples the tests are robust to skewed data because the means are close to normally distributed even when the data are not [4]. The rank-based tests (Mann-Whitney, Wilcoxon, Kruskal-Wallis) are worth using when the sample is small and the data clearly skewed or full of outliers, or when the outcome is an ordered score. They compare the distributions rather than the means, so report medians and interquartile ranges with them.

## Categorical outcomes

To compare proportions between groups, or to test whether two categorical variables are associated, use the chi-square test on the table of counts. It needs large enough expected counts. The usual rule, from Cochran, is that no expected count should be below 1 and no more than 20% should be below 5 [6]. For a 2 x 2 table with an expected count below 5, use Fisher's exact test instead [3].

When the same people are classified twice, for example by two tests or before and after an intervention, the observations are paired and McNemar's test is the right one.

A test only says whether an association is likely to be real. Report its size as well: the risk difference, the relative risk or the odds ratio, each with a confidence interval. For one categorical variable compared with proportions you set in advance, use the chi-square goodness of fit test.

## Relationships between variables

Correlation measures how closely two numeric variables move together. Pearson's coefficient measures a straight-line relationship and is sensitive to outliers. Spearman's rank correlation measures any relationship that consistently rises or falls, and suits skewed data and ordered scores.

Regression goes further: it describes how much the outcome changes for a given change in a predictor, and it can include several predictors at once. That is how studies adjust for confounding. Use linear regression for a continuous outcome and logistic regression for a binary one, and plan the model, including which variables to adjust for and why, in advance.

## Time-to-event outcomes

When the outcome is the time until something happens, such as death, relapse or recovery, some participants will not have had the event by the end of follow-up. Their times are censored: you know only that the event had not yet happened. Ordinary tests either discard these people or treat them wrongly. Survival methods use them properly: the Kaplan-Meier method to estimate the proportion event-free over time, the log-rank test to compare groups and Cox regression to adjust for other variables [1].

## Worked examples

> **Worked example 1: two independent groups**
>
> A continuous outcome is measured in 10 people in one group (mean 5.55, standard deviation 0.53) and 8 people in another (mean 6.94, standard deviation 0.30). The data are fictional and are the ones the two-sample t-test calculator opens with.
>
> The outcome is continuous, there are two groups and they are independent, so the test is the two-sample t-test. With Welch's version, t = -6.98 on 14.7 degrees of freedom and p < 0.0001. The mean difference is -1.39 (95% CI -1.81 to -0.96). Report the difference and its interval, not only the p-value.

> **Worked example 2: the same people measured twice**
>
> Ten people have a measurement before and after a programme (fictional data). The mean of the before values is 5.55 and of the after values 5.28, so the mean fall is 0.27.
>
> The observations are paired, so the test is the paired t-test: t = 2.40 on 9 degrees of freedom, p = 0.040, mean difference 0.27 (95% CI 0.02 to 0.52).
>
> Analysing the same 20 numbers wrongly as two independent groups gives p = 0.20 and a confidence interval from -0.16 to 0.70. The wrong test ignores that each person is compared with themselves, so it misses a difference that the right test detects.

> **Worked example 3: a 2 x 2 table**
>
> In one group 30 of 40 people have an outcome (75%), and in another 15 of 40 (37.5%). The outcome is binary and the groups are independent, so the first choice is the chi-square test. The smallest expected count is 17.5, well above 5, so the test is valid: χ² = 11.43 on 1 degree of freedom, p = 0.0007.
>
> With a much smaller study, 8 of 10 against 1 of 6, three of the four expected counts are below 5. Fisher's exact test is used instead and gives a two-sided p = 0.035.

## Check the assumptions

Every test rests on assumptions. Check the ones that matter for your choice and say in the methods how you checked them.

- **Independence.** Nearly all the tests above assume that each observation is independent of the others. Clustered data, such as patients within clinics or children within schools, break this assumption and need methods that allow for clustering.
- **Distribution.** Look at a histogram or a box plot of each group rather than relying on a formal test of normality. In small samples a normality test has little power to detect a problem, and in large samples it flags departures that do not matter [4].
- **Equal variances.** Welch's t-test does not need them. For ANOVA, compare the standard deviations of the groups; if one is more than about twice another, consider a rank-based test or a transformation.
- **Expected counts.** For the chi-square test, check the expected counts, not the observed ones [6].
- **Linearity.** For correlation and regression, plot the data to check that a straight line is a reasonable summary.

## Several tests and comparisons

Every test run at the 5% level has a 1 in 20 chance of a false positive when there is no real effect. Run many tests and some will be significant by chance. Name one primary outcome and one primary comparison in the protocol. For secondary comparisons, either report them as exploratory or adjust for multiplicity. The Bonferroni method, which divides the significance level by the number of tests, is simple and conservative [7].

## Common mistakes

- Using a test for independent groups on paired data, which wastes the pairing and often misses a real difference.
- Running separate t-tests for each pair of groups instead of ANOVA with a post hoc procedure.
- Using the chi-square test when expected counts are too small.
- Switching to a rank-based test in a large sample because a normality test was significant.
- Choosing the test after seeing the results, or reporting only the tests that gave p below 0.05.
- Reporting a p-value without the size of the effect and its confidence interval.

## Limitations of this guide

This guide covers the common tests for simple comparisons. It does not cover repeated measures over time, multilevel or clustered data, multiple regression in depth, equivalence and non-inferiority designs, or Bayesian methods. For those, and whenever the design is unusual, involve a statistician when you write the protocol, not after the data are collected.

## Use it in ToProt

Each test in the worked examples has a calculator that shows the working and writes a methods sentence: the [two-sample t-test](/tools/two-sample-t-test), the [paired t-test](/tools/paired-t-test), [one-way ANOVA](/tools/one-way-anova), the [chi-square test](/tools/chi-square-calculator), [Fisher's exact test](/tools/fishers-exact-test), [Pearson](/tools/pearson-correlation) and [Spearman](/tools/spearman-correlation) correlation, and [linear](/tools/simple-linear-regression) and [logistic](/tools/simple-logistic-regression) regression. The [statistical analysis plan generator](/tools/statistical-analysis-plan-generator) picks the usual test from your design and outcome and writes the analysis section of your protocol.
