import { buildQuestionnaire, codebookCsv, xlsform, type QRow, type Question } from "@/lib/builders/questionnaire";
import { goTos } from "@/lib/builders/questionnaire-docx";
import { REDCAP_HEAD, redcapRows } from "@/lib/builders/redcap";
import { defaultConsent } from "@/lib/data-collection/public-link";
import { responsesToDataset, type ResponseRow } from "@/lib/data-collection/to-dataset";
import { buildChart } from "@/lib/datastudio/chart-builder";
import type { ChartData } from "@/lib/datastudio/engine/common";
import { INSTRUMENT_BUILDERS } from "@/lib/tools/builders-instruments";
import { seeded } from "./dataset";
import { once } from "./once";

// The questions the Questionnaire Builder opens with, followed to the end: the printed form, the files, the form on a phone, the dataset
// and a chart. Only the answers are made up. Everything else is what the app's own code gives for them.

const field = (id: string) => INSTRUMENT_BUILDERS.find((t) => t.slug === "questionnaire-builder")!.fields.find((f) => f.id === id)!.default!;
const build = (rows: QRow[]) => { const r = buildQuestionnaire(rows); if (!r.ok) throw new Error(r.error); return r; };
export const SURVEY_TITLE = field("title");
export const demoSurvey = once(() => { const { questions } = build(JSON.parse(field("rows"))); return { questions, jumps: goTos(questions), consent: defaultConsent(SURVEY_TITLE) }; });
export const question = (n: number): Question => demoSurvey().questions.find((q) => q.n === n)!;

/** The first sheet or table of each file that Build makes for data collection, as rows with the head first. */
export const demoFiles = once(() => {
  const { questions } = demoSurvey(), pick = (rows: string[][], columns: string[]) => rows.map((r) => columns.map((c) => r[rows[0].indexOf(c)]));
  const codebook = codebookCsv(questions).split("\n").map((l) => [...l.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].map((m) => m[1].replace(/^"|"$/g, "").replace(/""/g, '"')));
  return {
    xlsform: pick(xlsform(questions, SURVEY_TITLE).survey, ["type", "name", "label", "relevant", "constraint"]),
    redcap: pick([REDCAP_HEAD, ...redcapRows(questions, SURVEY_TITLE)], ["Variable / Field Name", "Field Type", "Field Label", "Choices, Calculations, OR Slider Labels", "Branching Logic (Show field only if...)"]),
    codebook: pick(codebook, ["variable", "question", "type", "values", "range"]),
  };
});

const row = (text: string, more: Partial<QRow> = {}): QRow => ({ id: text, section: "", text, type: "yesno", options: "", required: "yes", unit: "", ...more } as QRow);
/** Questions with a wording problem, the words that cause it, and what the builder says. */
export const demoChecks = once(() => ([
  [row("Was the clinic clean and were the staff friendly"), "and"],
  [row("Don't you think the clinic was clean"), "Don't you"],
  [row("Do you always wash your hands before you eat"), "always"],
  [row("How long did you wait", { type: "integer" }), "How long"],
] as [QRow, string][]).map(([r, words]) => { const { questions, warnings } = build([r]); return { text: questions[0].text, words, says: warnings[0].replace(/^Question 1 /, "").replace(/: ".*"\./, ".") }; }));

/** 240 made-up answers, always the same ones. */
export const demoResponses = once(() => {
  const next = seeded(12);
  const one = (weights: number[]) => { let at = next() * weights.reduce((a, b) => a + b, 0); return weights.findIndex((w) => (at -= w) < 0); };
  const [age, sex, diarrhoea, days, staff] = [1, 2, 3, 4, 5].map(question);
  const start = Date.UTC(2026, 1, 2);
  const rows: ResponseRow[] = Array.from({ length: 240 }, (_, i) => {
    const had = one([0.36, 0.6, 0.04]);
    return {
      record_number: i + 1, created_at: new Date(start + Math.floor(i / 12) * 864e5).toISOString(), source: next() < 0.7 ? "team" : "public",
      answers: {
        [age.variable]: String(18 + Math.floor(next() * next() * 58)), [sex.variable]: sex.choices[one([0.58, 0.42])][0], [diarrhoea.variable]: diarrhoea.choices[had][0],
        ...(had === 0 ? { [days.variable]: String(1 + one([0.14, 0.24, 0.26, 0.16, 0.1, 0.06, 0.04])) } : {}), [staff.variable]: staff.choices[one([0.05, 0.12, 0.16, 0.41, 0.26])][0],
      },
    };
  });
  return responsesToDataset(demoSurvey().questions, rows).dataset;
});

/** A column of the dataset as a person reads it, with codes shown as their labels. */
export function column(variable: string): { label: string; cells: string[] } {
  const d = demoResponses(), j = d.variables.findIndex((v) => v.name === variable), v = d.variables[j];
  return { label: v.label ?? variable, cells: d.columns[j].map((c) => (c === null ? "" : v.valueLabels?.[String(c)] ?? String(c))) };
}

/** Data Studio's histogram of the answers to a number question. */
export const demoHistogram = (variable: string, bins: number): ChartData => buildChart({ kind: "histogram", x: variable, bins }, demoResponses());
