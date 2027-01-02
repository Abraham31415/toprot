import type { ChartData } from "@/lib/datastudio/engine/common";
import { objectiveOptions } from "@/lib/protocol/objective-links";
import type { DocNode } from "@/lib/writing/doc";
import { buildBlockContent } from "@/lib/writing/protocol-blocks";
import { DEMO_OBJECTIVES, DEMO_PLAN, DEMO_PROTOCOL, DEMO_VARIABLES } from "./study";

// What the homepage's pictures follow: a part of the made-up study's protocol, then what the app makes of it in Data Studio, the
// dissertation and the manuscript. The homepage is redrawn on the server while the site runs, so nothing here may read a file or run the
// statistics: the results are written out, and lib/features/__tests__/first-screen.test.ts compares them with what the app's own code
// makes of the study. Text that comes from the protocol is laid out here by the app's own code.

const plain = (n: DocNode): string => n.text ?? (n.content ?? []).map(plain).join("");
const variable = (slug: string) => DEMO_VARIABLES.find((v) => v.variable_slug === slug)?.variable_name;

/** Each specific objective: its name in documents, its short name in Data Studio, and its words. */
export const OBJECTIVES = objectiveOptions(DEMO_OBJECTIVES).slice(1).map((o) => ({ name: o.label, short: o.short, text: o.description }));
/** The analysis the protocol plans for each objective, as Data Studio lists it. */
export const PLANNED = DEMO_PLAN.map((p) => ({ method: p.method, on: [`of ${variable(p.outcome)}`, p.exposure && `by ${variable(p.exposure)}`].filter(Boolean).join(" ") }));

/** Where the results stand in the dissertation and in the article. */
export const FINDINGS = "Chapter 4: Findings";
export const RESULTS = "Results";

/** A table as both documents hold it, cut to some of its columns. `spare` is the column that gives way on the narrowest pages. */
export type CarriedTable = { title: string; columns: string[]; rows: string[][]; spare?: number };
/** The odds ratios of the regression, with the variables' own labels. */
export type Odds = { kind: "odds"; rows: { label: string; or: number; lo: number; hi: number }[] };

/** What answers each objective: the chart, the figures to follow from page to page (two share a name), and the tables under it in both documents. */
export const ANSWERS: { chart: ChartData | Odds; name?: string; figures: { label: string; value: string }[]; tables: CarriedTable[] }[] = [
  {
    chart: { kind: "bar", title: "myopia", categories: ["No", "Yes"], series: [{ name: "Count", values: [323, 105] }], yLabel: "Count" },
    figures: [{ label: "Yes: 105 children", value: "24.5%" }],
    tables: [{ title: "Table 1. Frequencies: Myopia (myopia)", columns: ["Category", "Frequency", "Percent"], rows: [["No", "323", "75.5"], ["Yes", "105", "24.5"], ["Total", "428", "100.0"]] }],
  },
  {
    chart: {
      kind: "box", title: "refractive_error by sex", yLabel: "refractive_error",
      groups: [
        { label: "Girl", min: -2.25, q1: -0.25, median: 0.25, q3: 0.8125, max: 2.25, whiskerLo: -1.75, whiskerHi: 2.25, outliers: [-2, -2.25, -2.25], n: 232, mean: 0.25 },
        { label: "Boy", min: -2.25, q1: -0.5, median: 0, q3: 0.75, max: 2.25, whiskerLo: -2.25, whiskerHi: 2.25, outliers: [], n: 196, mean: 0.12372448979591837 },
      ],
    },
    name: "Mean", figures: [{ label: "Girl", value: "0.25" }, { label: "Boy", value: "0.12" }],
    tables: [
      { title: "Table 2. Group statistics", columns: ["sex", "N", "Mean", "SD"], rows: [["Girl", "232", "0.25", "0.88"], ["Boy", "196", "0.12", "0.83"]] },
      { title: "Table 3. Independent-samples t-test", columns: ["Test", "Mean difference", "p"], rows: [["Welch (unequal variances)", "0.13", "0.129"], ["Student (equal variances)", "0.13", "0.130"]] },
    ],
  },
  {
    chart: {
      kind: "odds",
      rows: [
        { label: "Age (years)", or: 1.21, lo: 1.05, hi: 1.4 }, { label: "Sex: Boy (vs Girl)", or: 1.12, lo: 0.7, hi: 1.79 }, { label: "Time outdoors (hours a day)", or: 0.62, lo: 0.46, hi: 0.83 },
        { label: "Close work (hours a day)", or: 1.42, lo: 1.12, hi: 1.81 }, { label: "Parent with myopia", or: 2.48, lo: 1.47, hi: 4.19 },
      ],
    },
    figures: [{ label: "Time outdoors: odds ratio", value: "0.62" }],
    tables: [
      { title: "Table 5. Coefficients and odds ratios", columns: ["Term", "Odds ratio", "p"], spare: 3, rows: [["(Intercept)", "\u2013", "<0.001"], ["age", "1.21", "0.009"], ["sex: Boy (vs Girl)", "1.12", "0.629"], ["time_outdoors", "0.62", "0.001"], ["close_work", "1.42", "0.005"], ["parent_myopia: Yes (vs No)", "2.48", "<0.001"]] },
      { title: "Table 6. Model fit", columns: ["N", "Events", "AUC"], rows: [["421", "104", "0.69"]] },
    ],
  },
];

/** The article against one target journal's limits (lib/writing/journals.ts), and two lines of its reporting checklist. */
export const JOURNAL = { name: "Scientific Reports", limits: [{ label: "Main text", have: 1102, limit: 4500 }, { label: "Tables and figures", have: 7, limit: 8 }, { label: "Abstract", have: 81, limit: 200 }] };
export const REPORTED = { name: "STROBE", variables: { key: "7", topic: "All outcomes, exposures, predictors, confounders and effect modifiers defined" }, size: { key: "10", topic: "How the study size was arrived at" }, method: { key: "12", topic: "Statistical methods, including confounding, subgroups, missing data, loss to follow-up and sensitivity analyses" } };

// The two other parts of the protocol the pictures follow. Both documents take their words from it, so the app's own code writes them here.
const listed = buildBlockContent("variables", DEMO_PROTOCOL), at = listed.findIndex((n) => n.type === "bulletList" && plain(n).startsWith("Time outdoors"));
const [ours, ...others] = listed[at].content!;

/** One variable: as the protocol lists it in the methods, and its column in the data. */
export const VARIABLE = {
  name: "Time outdoors", role: "Exposure", listed: plain(ours), heading: plain(listed[at - 2]), linked: DEMO_VARIABLES.length,
  after: [{ ...listed[at], content: others }, ...listed.slice(at + 1), ...buildBlockContent("outcome_definition", DEMO_PROTOCOL)],
  mean: "2.35", sd: "0.81",
  chart: { kind: "histogram", title: "Distribution of Time outdoors (hours a day)", variable: "Time outdoors (hours a day)", bins: [3, 5, 23, 61, 109, 89, 72, 42, 14, 2, 1].map((count, i) => ({ lo: (i * 5) / 11, hi: ((i + 1) * 5) / 11, count })), normal: { mean: 2.352731591448931, sd: 0.8097168209727813, n: 421 } } satisfies ChartData as ChartData,
};

/** The analysis planned for the second objective, and the methods' sentence that names its test. */
const [first, ...rest] = buildBlockContent("analysis", DEMO_PROTOCOL), said = plain(first.content!.at(-1)!).split(/(?<=\.) /);
export const METHOD = {
  objective: 2, name: DEMO_PLAN[1].method, test: "t-test", heading: "Data analysis", sentence: said[1],
  after: [{ type: "paragraph", content: [{ type: "text", text: said.slice(2).join(" ") }] }, ...rest] as DocNode[],
};

/** The sample size: what the protocol works out, the sentence it writes in the methods, and the records collected. */
export const SIZE = {
  needed: 385, spare: "10%", recruit: 428, heading: "Study population and sampling",
  sentence: plain(buildBlockContent("sample_size", DEMO_PROTOCOL).at(-1)!).split(/(?<=\.) /).at(-1)!,
  after: [...buildBlockContent("sampling", DEMO_PROTOCOL), { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Instruments and data collection" }] }, ...listed.slice(0, at - 2)],
  rows: 428, complete: 421,
};
/** The chapter and the section of the article that hold them. */
export const METHODOLOGY = { dissertation: "Chapter 3: Research methodology", article: "Methods" };

/**
 * Common designs, by a short name: how many sections and questions a protocol for each has, and some of what it asks, in the app's words
 * (lib/protocol/quality.ts and lib/protocol/design-details.ts).
 */
export const DESIGNS = [
  { name: "Cross-sectional study", design: "Analytical cross-sectional study", sections: 10, questions: 4, asks: ["Sampling technique", "Recruitment procedure"] },
  { name: "Case-control study", design: "Case-control study", sections: 10, questions: 7, asks: ["Case definition", "Source of cases", "Matching"] },
  { name: "Cohort study", design: "Prospective cohort study", sections: 10, questions: 7, asks: ["Follow-up schedule", "Handling loss to follow-up"] },
  { name: "Randomised trial", design: "Randomised controlled trial (parallel group)", sections: 10, questions: 12, asks: ["Sequence generation", "Blinding", "Adverse events"] },
  { name: "Diagnostic accuracy study", design: "Diagnostic accuracy study", sections: 10, questions: 7, asks: ["Index test", "Reference standard", "Positivity cut-offs"] },
  { name: "Qualitative study", design: "Qualitative descriptive study", sections: 7, questions: 8, asks: ["Qualitative approach", "Analysis method", "Trustworthiness"] },
  { name: "Mixed-methods study", design: "Convergent parallel mixed-methods study", sections: 10, questions: 9, asks: ["Sampling technique", "Qualitative approach"] },
  { name: "Systematic review", design: "Systematic review", sections: 7, questions: 8, asks: ["Search strategy", "Screening process", "Data extraction"] },
];
