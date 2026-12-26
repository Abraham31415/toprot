import { z } from "zod";
import { wrapUntrusted } from "@/lib/ai/untrusted";
import { formatPassages, type Passage } from "@/lib/pdf/qa";
import { findQuote } from "./fulltext-suggest";
import type { Tool } from "./rob";

// Risk-of-bias helper. From the study's own PDF, the model suggests an answer for each domain, item or question of the review's tool,
// with a short reason and the words of the paper it relies on. Each answer must be one the tool offers, and its quote is checked word
// for word against the PDF; an answer without a quote found in the PDF is shown without a Use button, except answers that say the paper
// gives no information, which need no quote. Nothing is saved as a judgement until the assessor uses an answer and saves. Pure, for tests.

export type RobQuestion = { key: string; label: string; guide: string; options: { id: string; label: string }[]; noInfo: string[] };
export type RobSuggestion = { key: string; choice: string; reason: string; quote: string | null; page: number | null; supported: boolean };

/** Answers that mean the paper does not say, which need no quote. */
const NO_INFO = /no information|no description|not stated|unclear|can't tell|not applicable/i;

/** The questions a tool asks, each with the answers it offers. */
export function robQuestions(tool: Tool): RobQuestion[] {
  const noInfo = (opts: { id: string; label: string }[]) => opts.filter((o) => NO_INFO.test(o.label)).map((o) => o.id);
  if (tool.kind === "judgement") {
    const opts = tool.levels.map((l) => ({ id: l.id, label: l.label }));
    return tool.domains.map((d) => ({ key: d.id, label: `${d.short} ${d.label}`, guide: d.guide, options: opts, noInfo: noInfo(opts) }));
  }
  if (tool.kind === "stars") {
    return tool.items.map((it) => {
      const opts = it.options.map((o) => ({ id: o.id, label: o.label }));
      return { key: it.id, label: it.label, guide: tool.domains.find((d) => d.id === it.domain)?.label ?? "", options: opts, noInfo: noInfo(opts) };
    });
  }
  const opts = tool.answers.map((a) => ({ id: a.id, label: a.label }));
  return tool.domains.map((q) => ({ key: q.id, label: `${q.short} ${q.label}`, guide: q.guide, options: opts, noInfo: noInfo(opts) }));
}

export function robSystem(tool: Tool): string {
  return `You help a researcher assess a study included in their systematic review with ${tool.name} (${tool.use}). You suggest; the assessor decides.

You are given the tool's questions, each with a key and the answers it allows, and numbered excerpts of the study's PDF, each with its page. For each question:
- choice: the id of the answer the paper supports, judged as the tool's own guidance would. Choose an answer that says the paper gives no information when the excerpts do not say.
- reason: one or two short sentences on why.
- quote: the exact words from one excerpt that the choice relies on most, copied verbatim (at least a sentence). excerpt: that excerpt's number. Empty when the paper gives no information.
Answer every question once. Judge only from the excerpts. Do not use outside knowledge about the study.`;
}

export const robSchema = (questions: RobQuestion[]) => z.object({
  answers: z.array(z.object({
    key: z.string().describe("The question's key."),
    choice: z.string().describe("The id of the chosen answer."),
    reason: z.string(),
    quote: z.string().describe("Exact words from one excerpt that the choice relies on."),
    excerpt: z.number().int().describe("The number of the excerpt the quote comes from."),
  })).max(questions.length * 2),
});
export type RobModelOutput = { answers: { key: string; choice: string; reason: string; quote: string; excerpt: number }[] };

export function buildRobUser(questions: RobQuestion[], study: { label: string; title: string; outcome: string }, passages: Passage[]): string {
  const qs = questions.map((q) => `[${q.key}] ${q.label}${q.guide ? `\n  Guidance: ${q.guide}` : ""}\n  Answers: ${q.options.map((o) => `${o.id} = ${o.label}`).join("; ")}`).join("\n");
  return `Questions:\n${qs}\n\nStudy: ${study.label}. ${study.title}${study.outcome ? `\nResult or outcome assessed: ${study.outcome}` : ""}\n\n${wrapUntrusted(`Excerpts of the study's PDF:\n\n${formatPassages(passages)}`)}`;
}

const clip = (s: string, max: number) => { const t = s.replace(/\s+/g, " ").trim(); return t.length <= max ? t : `${t.slice(0, max - 3).trimEnd()}...`; };

/** One checked answer per question the tool asks, in the tool's order. Unknown keys and answers the tool does not offer are dropped. */
export function verifyRob(out: RobModelOutput, questions: RobQuestion[], passages: Passage[]): RobSuggestion[] {
  const got = new Map<string, RobSuggestion>();
  for (const a of out.answers) {
    const q = questions.find((x) => x.key === a.key.trim());
    if (!q || got.has(q.key) || !q.options.some((o) => o.id === a.choice.trim())) continue;
    const choice = a.choice.trim();
    const found = findQuote(a.quote, passages, a.excerpt);
    got.set(q.key, { key: q.key, choice, reason: clip(a.reason, 400) || "No reason given.", quote: found?.quote ?? null, page: found?.page ?? null, supported: !!found || q.noInfo.includes(choice) });
  }
  return questions.map((q) => got.get(q.key)).filter((x): x is RobSuggestion => !!x);
}

/** Searches of the PDF that find the passages each question turns on, when the whole paper does not fit. */
export const robQueries = (questions: RobQuestion[]): string[] => questions.map((q) => `${q.label}. ${q.guide}`.slice(0, 300));
