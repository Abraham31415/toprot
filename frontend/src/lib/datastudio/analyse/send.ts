// What "Analyse with AI" sends: the study's objectives and planned analyses, the protocol's variables with the column each is linked to,
// and the dataset's columns as names, labels, types, ranges and counts. No row and no answer of a category is ever sent, and private
// columns (IDs, names, dates of birth, contacts, free text) are left out whole. Without a project, the person's aim and main outcome
// stand in for the objectives. Pure, so a test can hold it to this.

import { CHART_FIT, chartLines } from "../chart-ai";
import { describeColumns, rowUnit, type ColumnInfo } from "../prepare/columns";
import { columnLine, oneLine } from "../prepare/send";
import type { ProtocolVar } from "../protocol-vars";
import type { Dataset } from "../types";
import { METHOD_BY_ID } from "../engine/registry";
import { PLAN_METHODS } from "./plan";

export const MAX_AIM = 400, MAX_EXTRA = 600;
const MAX_COLUMNS_CHARS = 14_000, MAX_STUDY_CHARS = 6_000;

export type AnalyseContext = {
  design?: string | null; question?: string | null;
  objectives: { ref: string; label: string; description: string }[];
  planned: { objectiveRef: string; method: string; outcome: string | null; exposure: string | null }[];
  vars: ProtocolVar[]; links: { slug: string; column: string }[];
};
export type AnalyseAsk = { aim?: string; outcome?: string; extra?: string };
export type AnalyseSent = { text: string; columns: string[]; private: number; more: number };

export function analyseText(d: Dataset, ctx: AnalyseContext, ask: AnalyseAsk): AnalyseSent {
  const all = describeColumns(d), open = all.filter((c) => c.kind !== "private" && c.kind !== "empty");
  const cols = new Set(open.map((c) => c.name)), colOf = new Map(ctx.links.filter((l) => cols.has(l.column)).map((l) => [l.slug, l.column]));
  const study: string[] = [];
  if (ctx.design) study.push(`Study design: ${oneLine(ctx.design, 200)}`);
  if (ctx.question) study.push(`Research question: ${oneLine(ctx.question, 400)}`);
  if (ctx.objectives.length) {
    study.push("OBJECTIVES:", ...ctx.objectives.map((o) => `- ${o.ref} | ${oneLine(o.label, 40)}: ${oneLine(o.description, 300)}`));
  } else if (ask.aim) {
    study.push(`AIM (no protocol; the researcher wrote): ${oneLine(ask.aim, MAX_AIM)}`);
    if (ask.outcome && cols.has(ask.outcome)) study.push(`MAIN OUTCOME COLUMN: ${ask.outcome}`);
  }
  if (ctx.planned.length) study.push("PLANNED IN THE PROTOCOL:", ...ctx.planned.map((p) => `- ${p.objectiveRef || "no objective"} | ${oneLine(p.method, 80)} | outcome: ${p.outcome ?? "not in this dataset"} | exposure or group: ${p.exposure ?? "none"}`));
  const order = ["outcome", "exposure", "covariate"];
  const vars = ctx.vars.filter((v) => order.includes(v.role)).sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role));
  if (vars.length) study.push("PROTOCOL VARIABLES (role, and the column that holds it):", ...vars.map((v) => `- ${oneLine(v.name, 100)} | ${v.role} | ${colOf.get(v.slug) ? `column ${colOf.get(v.slug)}` : "no column in this dataset"}${v.description ? ` | ${oneLine(v.description, 200)}` : ""}`));
  let studyText = study.join("\n");
  if (studyText.length > MAX_STUDY_CHARS) studyText = `${studyText.slice(0, MAX_STUDY_CHARS)}\n(cut short)`;
  // Columns linked to the protocol first, then the rest in order, in full while there is room, then by name.
  const linked = new Set(colOf.values());
  const ranked = [...open].sort((a, b) => Number(linked.has(b.name)) - Number(linked.has(a.name)) || a.index - b.index);
  const chosen: ColumnInfo[] = [], names: string[] = [];
  let used = 0;
  for (const c of ranked) {
    const l = columnLine(c).length + 1;
    if (!names.length && used + l <= MAX_COLUMNS_CHARS) { used += l; chosen.push(c); } else if (used + c.name.length + 2 <= MAX_COLUMNS_CHARS + 2_000) { used += c.name.length + 2; names.push(c.name); }
  }
  chosen.sort((a, b) => a.index - b.index);
  const unit = rowUnit(d);
  const parts = [studyText, `COLUMNS (${chosen.length} of ${d.variables.length}; each row is ${unit.one === "row" ? "one row" : `one ${unit.one}`}):\n${chosen.map((c) => columnLine(c)).join("\n")}`];
  if (names.length) parts.push(`MORE COLUMNS (names only):\n${names.join(", ")}`);
  if (ask.extra?.trim()) parts.push(`ALSO ASKED: ${oneLine(ask.extra, MAX_EXTRA)}`);
  return { text: parts.filter(Boolean).join("\n\n"), columns: chosen.map((c) => c.name), private: all.filter((c) => c.kind === "private").length, more: open.length - chosen.length - names.length };
}

const methodLines = () => PLAN_METHODS.map((m) => `- ${m}: ${METHOD_BY_ID.get(m)!.label}. ${METHOD_BY_ID.get(m)!.summary}`).join("\n");

export const ANALYSE_SYSTEM = `You plan the analysis of a health research dataset in ToProt Data Studio. You never see the rows and you never calculate anything: you choose, for each objective, which Data Studio method answers it and which columns it uses. ToProt checks your choices against the data, the researcher ticks, changes or drops each one, and ToProt's own tested engine computes every number.

Methods you may use (method id: name. what it gives):
${methodLines()}

How to plan:
- Start with one table1 describing the participants: the exposures and covariates, and the outcome, by nothing (leave by empty) unless a grouping is the main comparison.
- Then, for each objective in OBJECTIVES (or the AIM when there is no protocol), propose the one analysis that answers it, or two when a descriptive table and a comparison are both needed. Use the objective's ref in objective_ref; use "" for the Table 1 and for anything not tied to an objective.
- Follow PLANNED IN THE PROTOCOL where it fits the data; choose a better method only when the planned one cannot answer the objective with these columns, and say so in the reason.
- A prevalence or proportion objective: frequencies, or findings_table for several yes/no findings.
- Factors associated with a yes/no outcome: associated_factors (odds ratios); use prevalence_ratios instead in a cross-sectional or cohort study when the outcome is common (roughly more than 10% have it) and say so in the reason. With a measurement as the outcome: factors_continuous. With follow-up time and an event: hazard_ratios, and kaplan_meier for the curves.
- Put every candidate factor in factors. Never put the outcome in factors. Set adjust_rule and adjusted for the adjusted model:
  - "protocol" (the default when the protocol names roles): adjusted holds the objective's main exposure and the covariates the protocol names as confounders. Other exposures stay in factors and are reported crude.
  - "p": factors whose crude p-value is below 0.2 are chosen when it runs; leave adjusted empty. Use it only when the protocol names no confounders, and say so in the reason.
  - "all" only when the protocol asks for every factor to be adjusted together; "pick" when you chose the set yourself for another reason, given in the reason.
  - Keep the adjusted model to about 10 events (people with the less common answer of the outcome; everyone for a measurement) for each coefficient. A category factor with k categories takes k - 1 coefficients, a number takes 1. Count from the column lines. When the protocol's set is larger than that, use "pick", keep the main exposure and the confounders most likely to matter (usually age and sex), and name in the reason what you left out.
- For every other method leave adjust_rule as "".
- Comparing a measurement between groups: ttest_ind (two groups) or anova_oneway (more), or mannwhitney and kruskal for skewed measurements or ordered categories. Two categories: crosstab.
- Diagnostic accuracy of one or more tests against a reference standard: diagnostic_compare, with the reference in outcome and the tests in tests.
- Fill only the fields the method uses: outcome (the outcome column; for kaplan_meier and cox the event column), time (follow-up time), exposure (the grouping column for crosstab rows and group comparisons), by (the column a descriptive table is split by), variables (for table1, describe, frequencies, findings_table, correlation), factors, adjusted, tests. Leave event empty. Leave every other field as "" or [].
- Use only column names listed under COLUMNS or MORE COLUMNS, copied exactly. Never invent a column. If an objective needs a column the dataset does not have, propose nothing for it and say which is missing in message.
- reason: one plain sentence saying why this method fits this objective and these columns.
- check_first: one plain sentence naming the assumption or data check the researcher should look at first (for example, at least 10 events per factor, or whether the measurement is skewed), or "".
- message: one or two plain sentences for the researcher: what the plan covers and anything it could not cover. Never report a result or a number from the data.
- At most 14 items.

Analysis log: when an ANALYSIS LOG is given, it lists what was already done to this dataset and why. Build on it: use the columns made for the objectives, and do not propose again a suggestion the researcher dismissed. An analysis already run is not proposed again as it was. The exception is a factors table or model whose log entry shows fewer than 10 events per coefficient: propose that table again with a smaller adjusted model within the events (adjust_rule "protocol" when the protocol's set fits, otherwise "pick" with the main exposure and the confounders most likely to matter), and say in the reason that the earlier model had too few events per coefficient and which factors you left out. The researcher decides whether to run it.

Figures:
- In figures, propose at most one figure per objective, and only where a figure helps a reader more than the table, from these charts (kind: name. what it needs):
${chartLines()}
- Do not propose a figure for an objective answered by associated_factors, prevalence_ratios, factors_continuous, hazard_ratios, logistic_regression, linear_regression or cox: its forest plot comes with the result. Kaplan-Meier curves come with kaplan_meier.
${CHART_FIT}
- A yes/no outcome across the categories of one factor: bar with stat "percent". Several yes/no findings or diagnoses by a group: one yesno figure, not one bar chart each.
- objective_ref as for items. reason: one plain sentence.
- figures may be empty.`;

// --- Follow-up questions about the plan on screen ------------------------------------------------------------------------------------

export const MAX_QUESTION = 500;
/** One line of the plan on screen: its objective, method, columns and reason. */
export type PlanLine = { objective: string; method: string; summary: string; reason: string };
export function planText(lines: PlanLine[]): string {
  if (!lines.length) return "(empty)";
  return lines.map((l, i) => `${i + 1}. [${l.objective || "no objective"}] ${l.method}: ${l.summary}${l.reason ? `. Reason given: ${l.reason}` : ""}`).join("\n");
}
export const FOLLOW_UP_RULES = `FOLLOW-UP: the researcher is looking at the CURRENT PLAN and asks a QUESTION about it. This time:
- message is your answer: two to five plain sentences, from the protocol, the columns, the analysis log and the rules above. Say why a column or method was or was not chosen, and what the events per coefficient allow. Never give a result: nothing has been run.
- items holds only analyses that change or are added because of the question (for example "add smoking status" or a smaller adjusted model), with their objective_ref, complete as in a full plan. Leave items empty when the answer changes nothing. The researcher decides whether to use them; nothing runs by itself.
- figures: when the QUESTION asks for a chart, graph or figure, the one chart that best shows it (rules under Figures above, including for objectives whose result draws its own plot), with its objective_ref; otherwise empty. Never answer that the chart cannot be made when a chart in the list fits: propose it.`;
