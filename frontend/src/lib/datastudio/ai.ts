// Grounding for the AI Research Analyst. The model receives only the structured output of the deterministic engine (aggregated
// estimates, tables, diagnostics and variable names) and never the raw rows. After it answers, every number it wrote is checked
// against the numbers it was given; anything that cannot be traced is flagged to the reader.

import { fmt, fmtP, type AnalysisResult, type TableCell } from "./engine/common";

export type AnalystTask = "interpret" | "results" | "methods" | "assumptions" | "caption" | "next_steps";
export const TASK_LABEL: Record<AnalystTask, string> = {
  interpret: "Explain these results in plain language",
  results: "Draft a results paragraph for a manuscript",
  methods: "Draft the statistical methods text",
  assumptions: "Explain the assumption checks and warnings",
  caption: "Draft table and figure captions",
  next_steps: "Suggest further analyses or visualisations",
};

/** What the study is about, so the AI writes for this study without the researcher typing it. Built from the protocol on the server. */
export type StudyContext = { design?: string | null; objective?: string | null; plannedMethod?: string | null; question?: string | null };

export function studyContextForPrompt(c: StudyContext): string {
  const lines: string[] = [];
  if (c.design) lines.push(`Study design: ${oneLine(c.design)}`);
  if (c.question) lines.push(`Research question: ${oneLine(c.question)}`);
  if (c.objective) lines.push(`The objective this result answers: ${oneLine(c.objective)}`);
  if (c.plannedMethod) lines.push(`Analysis planned in the protocol for this objective: ${oneLine(c.plannedMethod)}`);
  return lines.join("\n");
}
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 600);

/** The task for a results section that covers every saved result linked to one objective. */
export const OBJECTIVE_TASK =
  "Draft the results text for this objective as one or two paragraphs for a manuscript, covering every RESULT below in a logical order. " +
  "Report each estimate with its confidence interval or p-value. Do not interpret beyond what the results show.";

// How text that goes into a dissertation or article is written. The explaining tasks (interpret, assumptions, next steps) keep the
// plain instructions above: they are for the researcher's own understanding.
const IN_THE_MANUSCRIPT =
  "This text goes straight into a dissertation or journal article. Write it as an experienced researcher would. " +
  "Where these rules differ from the ones above, follow these. Where the researcher asks for another style, follow the researcher, but never invent a number.";

const RESULTS_STYLE = `${IN_THE_MANUSCRIPT}
- Results section style: formal, past tense, third person. Report findings only. No interpretation, advice, recommendations, limitations, or remarks about what the output lacks or what should be confirmed.
- Begin with how many were included, and how many had missing data if any did.
- Continuous variables: mean (standard deviation) when roughly symmetrical. When clearly skewed, give the median (interquartile range, Q1 to Q3) first; the mean (standard deviation) may follow. Categorical variables: n (%).
- Comparisons and associations: the direction, the estimate, its 95% confidence interval and the p-value. Write "no statistically significant difference", not "no difference".
- Round for reading: usually one decimal place for means, standard deviations and percentages; two for ratios, coefficients and test statistics; three for p-values. Whole numbers stay whole.
- Never work out a new figure, such as a difference, total or ratio, that the RESULT does not show.
- Leave out standard errors, skewness, kurtosis, coefficients of variation, assumption tests and software, unless the researcher asks.
- Call variables by their labels or in ordinary words, not by column names. Define each abbreviation once.
- A warning that changes whether a finding can be trusted gets one short factual sentence. Say nothing about other warnings.`;

const METHODS_STYLE = `${IN_THE_MANUSCRIPT}
- Statistical methods subsection: formal, past tense. Say what was summarised or compared, with which measures and tests, and the confidence or significance level if the RESULT states it.
- No findings, no interpretation, no advice.`;

const CAPTION_STYLE = `${IN_THE_MANUSCRIPT}
- Each caption is a short title saying what is shown and in whom, with the number included. Add a footnote only to define abbreviations or symbols.
- No findings in sentences, no interpretation, no advice.`;

/** The instructions for one task: the analyst's rules, and the writing style for text that goes into a manuscript. */
export function analystSystem(task: AnalystTask | "objective"): string {
  const style = task === "results" || task === "objective" ? RESULTS_STYLE : task === "methods" ? METHODS_STYLE : task === "caption" ? CAPTION_STYLE : null;
  return style ? `${ANALYST_SYSTEM}\n\n${style}` : ANALYST_SYSTEM;
}

/** A conversation about one RESULT: the researcher's own questions, with the earlier turns for context. */
export const CHAT_RULES = `This is a conversation about the RESULT. Answer the researcher's latest QUESTION directly and briefly, in plain words, using the earlier turns for context. If they ask you to rewrite an earlier answer, rewrite it.
- You cannot run analyses. When the answer needs a number the RESULT does not show, say that this result does not show it, and where it helps, propose what to run in ToProt's Statistical Laboratory: the method and the variables, or the change to rerun (for example a smaller adjusted model when there are too few events per coefficient). Never give the number yourself.
- When the RESULT's events-per-variable check is below 10, say so whenever you discuss the adjusted estimates: they may be unstable. Offer a smaller model as the SUGGESTION, within the events, keeping the main exposure and the confounders most likely to matter.
- When asked how something was done or chosen (a recode, which factors were adjusted for and why), answer from the ANALYSIS LOG and the RESULT's method text. If neither says, say so.
- Follow the rules above for every number.`;

export function analystChatSystem(): string {
  return `${ANALYST_SYSTEM}\n\n${CHAT_RULES}`;
}

/** The earlier turns of a conversation, as sent: the newest few, each cut to a sensible length. */
export const MAX_TURNS = 6;
export function conversationText(turns: { q: string; a: string }[]): string {
  return turns.slice(-MAX_TURNS).map((t) => `RESEARCHER: ${t.q.replace(/\s+/g, " ").trim().slice(0, 800)}\nYOU: ${t.a.trim().slice(0, 3000)}`).join("\n\n");
}

/** Rewrites a text so that every number in it comes from the RESULT. Used when the number check flags something. */
export const FIX_SYSTEM = `${"You are correcting a draft written about statistical results that were computed by validated software."}

Rules:
- Return the same text with the same meaning, structure and length, changing only what is needed.
- Every number in your text must appear in the RESULT exactly as written there (a proportion may be written as the percentage shown in the RESULT).
- Where the draft gives a number that is not in the RESULT, replace it with the right number from the RESULT, or, if there is none, remove the number and reword the sentence so it stays true.
- Do not add new claims, numbers or citations. Plain prose only.`;

export const ANALYST_SYSTEM = `You are a careful biostatistician helping a researcher understand and report an analysis that has ALREADY been computed by validated statistical software. You never compute, re-estimate, round differently, or invent numbers.

Rules:
- Use only numbers that appear in the RESULT below, copied exactly as written there (you may express a proportion as a percentage only if the RESULT shows it that way). If a number you would like is not in the RESULT, say it is not available.
- Distinguish association from causation. Never claim a cause unless the user states the design was a randomised trial, and even then be measured.
- Distinguish statistical significance from practical or clinical importance; comment on the size and precision of effects (confidence intervals), not only p-values.
- A confidence interval is about the procedure: do not say "there is a 95% probability the true value lies in this interval".
- A non-significant result is not evidence of no effect; mention the interval width.
- Treat the analysis as exploratory unless the user says it was prespecified.
- Mention any warnings or violated assumptions in the RESULT that affect interpretation.
- Model fit (R-squared, AUC on the same data) is not predictive validity on new data.
- Be concise and specific. Use plain prose with short paragraphs; no headings unless asked; no markdown tables.`;

const cell = (c: TableCell, kind?: string): string => (c === null ? "-" : typeof c === "number" ? (kind === "p" ? fmtP(c) : kind === "int" ? String(c) : fmt(c, Math.abs(c) >= 100 ? 1 : 3)) : c);

/** Compact, human-readable rendering of a result for the prompt (and for the user to inspect exactly what was sent). */
export function resultForPrompt(r: AnalysisResult, ctx: { datasetName: string; versionNo: number; variables: { name: string; label?: string }[] }): string {
  const lines: string[] = [];
  lines.push(`ANALYSIS: ${r.title}`);
  lines.push(`Dataset: "${ctx.datasetName}", version ${ctx.versionNo}. Observations used: ${r.n.used} of ${r.n.total} (${r.n.excluded} excluded for missing data).`);
  lines.push(`Method as performed: ${r.methodsText}`);
  const labelled = ctx.variables.filter((v) => v.label);
  if (labelled.length) lines.push(`Variable labels: ${labelled.slice(0, 40).map((v) => `${v.name} = "${v.label}"`).join("; ")}`);
  for (const t of r.tables.slice(0, 8)) {
    lines.push("", `TABLE: ${t.title}`, t.columns.join(" | "));
    for (const row of t.rows.slice(0, 120)) lines.push(row.map((c, k) => cell(c, t.kinds?.[k])).join(" | "));
    if (t.rows.length > 120) lines.push(`(${t.rows.length - 120} more rows not shown)`);
    for (const n of t.notes ?? []) lines.push(`Note: ${n}`);
  }
  if (r.assumptions.length) { lines.push("", "ASSUMPTION CHECKS:"); for (const a of r.assumptions) lines.push(`- ${a.name} [${a.status}]: ${a.detail}`); }
  if (r.warnings.length) { lines.push("", "WARNINGS:"); for (const w of r.warnings) lines.push(`- (${w.level}) ${w.text}`); }
  return lines.join("\n");
}

/** Numbers as they appear in text, normalised: "0.034", "<0.001", "12.5%", "1,234" -> 1234. */
export function numbersIn(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/(?<![A-Za-z_])-?\d{1,3}(?:,\d{3})+(?:\.\d+)?|(?<![A-Za-z_\d.])-?\d*\.?\d+(?:[eE][+-]?\d+)?/g)) {
    const raw = m[0].replace(/,/g, "");
    if (raw === "." || raw === "-") continue;
    out.push(raw);
  }
  return out;
}

const norm = (s: string) => { const n = Number(s); return Number.isFinite(n) ? String(n) : s; };

/**
 * Returns numbers in the AI text that do not appear in the source. Small integers (0 to 10), years, and the conventional constants
 * (95, 0.05, 1.96 and the like) are allowed because they are used in ordinary prose. Percentages may also match a proportion.
 */
export function untracedNumbers(aiText: string, source: string): string[] {
  const src = new Set(numbersIn(source).map(norm));
  const allowed = new Set(["0.05", "0.01", "0.001", "95", "90", "99", "1.96", "100", "50"]);
  const bad: string[] = [];
  for (const raw of numbersIn(aiText)) {
    const n = Number(raw), k = norm(raw);
    if (src.has(k) || allowed.has(k)) continue;
    if (Number.isInteger(n) && n >= 0 && n <= 10) continue;
    if (Number.isInteger(n) && n >= 1900 && n <= 2100) continue;
    // "34.5%" written for a proportion 0.345 shown in the source
    if (src.has(norm(String(+(n / 100).toPrecision(12)))) || src.has(norm(String(+(n * 100).toPrecision(12))))) continue;
    // Rounding to fewer decimals than the source shows: accept if some source number rounds to it.
    const decimals = (raw.split(".")[1] ?? "").length;
    let rounded = false;
    for (const s of src) { const v = Number(s); if (Number.isFinite(v) && Number(v.toFixed(decimals)) === n && decimals < ((s.split(".")[1] ?? "").length)) { rounded = true; break; } }
    if (rounded) continue;
    if (!bad.includes(raw)) bad.push(raw);
  }
  return bad;
}
