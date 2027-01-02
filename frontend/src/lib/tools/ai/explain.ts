import { z } from "zod";
import { untracedNumbers } from "@/lib/datastudio/ai";
import type { Calculator, Field, ToolResult } from "../types";

// After a calculator result on the Research Toolkit: AI explains it in plain words, or, for a sample size, writes the justification
// paragraph for a protocol. The result is recomputed on the server from the inputs (the browser's copy is never used), and the text
// sent to the model is sourceText below. Every number in what comes back is checked against that text, and the paragraph may cite
// only the references stored with the calculator, by their number in its list.

export type ExplainKind = "explain" | "justify";
export const MAX_EXPLAIN_SOURCE = 12_000;

export { canExplain, canJustify } from "./prefill";

const visible = (f: Field, v: Record<string, string>) => !f.showIf || v[f.showIf.id] === f.showIf.equals;

function inputValue(f: Field, raw: string): string {
  if (f.kind === "select") return f.options?.find((o) => o.value === raw)?.label ?? raw;
  return raw.replace(/\s+/g, " ").trim();
}

/** The calculator's inputs and output as plain text. This is exactly what the model reads, and what its numbers are checked against. */
export function sourceText(calc: Calculator, raw: Record<string, string>, r: ToolResult): string {
  const lines: string[] = [`CALCULATOR: ${calc.name}`, `What it does: ${calc.summary}`, "", "INPUTS:"];
  for (const f of calc.fields) if (visible(f, raw)) lines.push(`- ${f.label}: ${inputValue(f, raw[f.id] ?? f.default).slice(0, 400)}`);
  lines.push("", "RESULT:");
  if (r.headline) lines.push(`${r.headline.label}: ${r.headline.value}`);
  for (const [k, v] of r.rows ?? []) lines.push(`${k}: ${v}`);
  if (r.table) {
    lines.push(r.table.head.join(" | "));
    for (const row of r.table.rows.slice(0, 40)) lines.push(row.join(" | "));
  }
  if (r.steps?.length) { lines.push("", "CALCULATION STEPS:"); r.steps.slice(0, 20).forEach((s, i) => lines.push(`${i + 1}. ${s}`)); }
  if (r.notes?.length) { lines.push("", "NOTES:"); for (const n of r.notes.slice(0, 10)) lines.push(`- ${n}`); }
  if (r.methods) lines.push("", `METHODS SENTENCE: ${r.methods}`);
  lines.push("", `FORMULA: ${calc.formula}`);
  if (calc.assumptions.length) lines.push("", "ASSUMPTIONS:", ...calc.assumptions.map((a) => `- ${a}`));
  lines.push("", "REFERENCES:", ...calc.references.map((x, i) => `[${i + 1}] ${x}`));
  return lines.join("\n").slice(0, MAX_EXPLAIN_SOURCE);
}

const COMMON = `Use only the calculator's inputs and result below. Every number you write must appear in them, written the same way or rounded; never compute, convert or add a number of your own. Do not invent sources, authors or years. Write in plain, correct English for a health researcher, without headings, bullet points or markdown.`;

export const EXPLAIN_SYSTEM = `You explain a research calculator's result to the researcher who ran it.
${COMMON}
In "text", write two or three short paragraphs: what the result means in plain words, what drives it (which inputs matter most, and in which direction), and what to check before relying on it (the assumptions that matter for this result). Keep it under 220 words. Leave "cites" empty.`;

export const JUSTIFY_SYSTEM = `You write the sample size justification paragraph of a research protocol from a sample size calculator's result.
${COMMON}
In "text", write one paragraph of formal protocol prose, in the future tense, that states the method and formula used, every input value with what it means (for example the expected proportion, margin of error, confidence level, power, effect size, allocation ratio and adjustments such as nonresponse or design effect, where given), and the resulting sample size, including any per-group and adjusted totals the result shows. Where the inputs came from the literature or a pilot study, leave a bracketed gap such as [source of the expected proportion] for the researcher to complete, rather than naming a source. Keep it under 200 words.
In "cites", give the numbers of the REFERENCES (from the list) that describe the formula used, at most two. Do not write a reference list or citation numbers in the text; you may name the formula's authors only as the REFERENCES or the METHODS SENTENCE name them.`;

export const ExplainSchema = z.object({
  text: z.string().describe("Plain prose"),
  cites: z.array(z.number().int()).describe("Reference numbers from REFERENCES, or empty"),
});

export type ExplainResult = { text: string; references: string[]; untraced: string[]; namesSource: boolean };

/**
 * Whether the text names an author (as "Smith et al." or "(Smith, 2004)") who is not in the source, so a source the calculator's own
 * references and methods sentence did not give.
 */
export function namesOtherSource(text: string, source: string): boolean {
  const names = [
    ...[...text.matchAll(/\b([A-Z][A-Za-z'-]+)\s+et al\b/g)].map((m) => m[1]),
    ...[...text.matchAll(/\(\s*([A-Z][A-Za-z'-]+)(?:\s+(?:and|&)\s+[A-Z][A-Za-z'-]+)?,?\s+(?:19|20)\d{2}[a-z]?\s*\)/g)].map((m) => m[1]),
  ];
  if (/\bet al\b/.test(text) && !names.length) return true;
  return names.some((n) => !source.includes(n));
}

/** What the model answered, checked: numbers against the source text, references against the calculator's own list. */
export function readExplain(raw: z.infer<typeof ExplainSchema>, calc: Calculator, source: string, kind: ExplainKind): ExplainResult {
  const text = String(raw.text ?? "").replace(/\r\n?/g, "\n").replace(/[*#]+/g, "").replace(/\n{3,}/g, "\n\n").trim().slice(0, 3000);
  const picked = kind === "justify" ? [...new Set((raw.cites ?? []).filter((n) => Number.isInteger(n) && n >= 1 && n <= calc.references.length))].slice(0, 2) : [];
  return { text, references: picked.map((n) => calc.references[n - 1]), untraced: untracedNumbers(text, source), namesSource: namesOtherSource(text, source) };
}

/** The paragraph as it goes into a protocol: the text, then the formula's source from the calculator's own references. */
export function paragraphForProtocol(text: string, references: string[]): string {
  const t = text.trim();
  return references.length ? `${t}\n\nFormula source: ${references.join("; ")}` : t;
}
