import { EDITING_STYLE, SCIENTIFIC_STYLE } from "@/lib/ai/style";
import { z } from "zod";
import { citeSplit } from "@/lib/protocol/background-cites";
import { locateQuote } from "@/lib/pdf/qa";
import { redactUnverifiedCitations, type KnownRef } from "@/lib/assistant/citations";
import type { CitationRef, Doc, DocNode } from "./doc";

// AI help inside the manuscript editor: rewriting a passage, reviewing a section, finding support for a claim, checking Methods against
// the protocol, and drafting a section from the project's own material. This module holds the prompts, the output schemas and the
// checks. Every model output is checked here against the text it was given before the user sees it: quotes must be found word for
// word, numbers must be traceable to a source, citations can only be references saved in the project, and citation-shaped text that
// is not a saved reference is removed. Nothing here changes a manuscript; the editor applies what the user accepts.

// ---- Reading the document ----

const inline = (n: DocNode): string => (n.type === "text" ? n.text ?? "" : n.type === "hardBreak" ? " " : (n.content ?? []).map(inline).join(""));
const TEXT_BLOCKS = new Set(["paragraph", "heading", "codeBlock"]);

/** Text of a list of blocks, one line per paragraph. Tables are included when `tables` is true. */
function blocksText(blocks: DocNode[], tables: boolean): string {
  const lines: string[] = [];
  const walk = (n: DocNode) => {
    if (n.type === "table" && !tables) return;
    if (TEXT_BLOCKS.has(n.type)) { const t = inline(n).trim(); if (t) lines.push(t); return; }
    if (n.type === "figure") { const c = String(n.attrs?.caption ?? "").trim(); if (c) lines.push(c); return; }
    if (n.type === "tableRow") { const cells = (n.content ?? []).map((c) => blocksText(c.content ?? [], true).replace(/\n/g, " ")); lines.push(cells.join(" | ")); return; }
    n.content?.forEach(walk);
  };
  blocks.forEach(walk);
  return lines.join("\n");
}

export type Section = { index: number; title: string; level: number; text: string };

/** Every section: a heading and the blocks under it, up to the next heading at the same or a higher level (subsections included). */
export function docSections(doc: Doc): Section[] {
  const heads: { at: number; level: number; title: string }[] = [];
  doc.content.forEach((b, at) => { if (b.type === "heading") heads.push({ at, level: Number(b.attrs?.level ?? 2), title: inline(b).trim() }); });
  return heads.map((h, index) => {
    let end = doc.content.length;
    for (let k = index + 1; k < heads.length; k++) if (heads[k].level <= h.level) { end = heads[k].at; break; }
    return { index, title: h.title, level: h.level, text: blocksText(doc.content.slice(h.at + 1, end), true) };
  });
}

/** The whole document as text, one line per paragraph, tables included. */
export const docText = (doc: Doc): string => blocksText(doc.content, true);

/** The text of every table in the document, row by row. */
export function tablesText(doc: Doc): string {
  return blocksText(doc.content.filter((b) => b.type === "table"), true);
}

// ---- Numbers ----

const NUMBER = /\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g;
const LABEL_BEFORE = /(table|figure|fig\.?|supplementary|appendix|section|step|model|chapter|page|version|wave|round|phase|day|week|month|year|grade|stage|level)\s*$/i;

/** Numbers in a text, without thousands separators. Labels such as "Table 2" are skipped. */
export function numbersIn(text: string, skipLabels = false): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(NUMBER)) {
    if (skipLabels && LABEL_BEFORE.test(text.slice(Math.max(0, m.index! - 14), m.index!))) continue;
    out.push(m[0].replace(/,/g, ""));
  }
  return out;
}

/** True when `n` is one of `pool`, also when a pool number rounds to `n` at n's decimal places (18.04 in a table, "18.0" in text). */
export function traced(n: string, pool: number[]): boolean {
  const v = Number(n);
  if (!Number.isFinite(v)) return true;
  const decimals = n.includes(".") ? n.split(".")[1].length : 0;
  const f = 10 ** decimals;
  return pool.some((p) => p === v || Math.round(p * f) / f === v);
}

const isYear = (n: string) => /^\d{4}$/.test(n) && Number(n) >= 1900 && Number(n) <= 2100;
const pool = (texts: string[]) => texts.flatMap((t) => numbersIn(t)).map(Number).filter(Number.isFinite);

export type NumberIssue = { section: string; number: string; excerpt: string };

/**
 * Numbers written in a results or findings section that appear in no table of the manuscript and in none of `sources` (for example
 * the protocol). No AI: a plain comparison. Small whole numbers (0 to 10) and years are skipped, since they are usually counts in words.
 */
export function untracedResultNumbers(doc: Doc, sources: string[] = []): NumberIssue[] {
  const known = pool([tablesText(doc), ...sources]);
  const out: NumberIssue[] = [];
  for (const s of docSections(doc)) {
    if (!/\b(results?|findings)\b/i.test(s.title) || /discussion/i.test(s.title)) continue;
    const prose = s.text.split("\n").filter((l) => !l.includes(" | "));
    for (const line of prose) {
      for (const n of new Set(numbersIn(line, true))) {
        if (isYear(n) || (/^\d+$/.test(n) && Number(n) <= 10) || traced(n, known)) continue;
        const at = line.indexOf(n);
        out.push({ section: s.title, number: n, excerpt: line.slice(Math.max(0, at - 60), at + n.length + 60).trim() });
      }
    }
  }
  return out;
}

// ---- 1. Rewriting a passage ----

export const REWRITE_MODES = {
  clarify: { label: "Clarify", task: "Make the passage clearer and easier to follow. Keep the same length or shorter." },
  shorten: { label: "Shorten", task: "Make the passage noticeably shorter (about a third shorter) without losing any point it makes." },
  formal: { label: "Academic tone", task: "Rewrite the passage in a formal academic register suitable for a journal article or thesis." },
  grammar: { label: "Fix grammar", task: "Correct grammar, spelling and punctuation only. Change as little as possible." },
  expand: { label: "Expand", task: "Make the passage fuller: state each point completely, spell out reasoning the reader would otherwise have to infer, and link the sentences. Use only what the passage says or plainly implies: add no new fact, example, number, claim or source. At most about half as long again." },
  simplify: { label: "Simplify", task: "Rewrite the passage in plain language a non-specialist can follow, as in a lay summary: short sentences, everyday words, and a brief explanation of each technical term the first time it appears. Keep every finding and how certain it is." },
  paraphrase: { label: "Paraphrase", task: "Reword the passage substantially, with different sentence structures and wording, so that it does not follow the original phrasing, while saying exactly the same thing." },
  voice: { label: "Change voice", task: "" },
  flow: { label: "Fix flow", task: "Improve how the sentences connect: their order, transitions, linking words and references back to the previous sentence, so the passage reads as one line of argument. Change the wording only as much as that needs." },
  translate: { label: "Translate", task: "" },
} as const;
export type RewriteMode = keyof typeof REWRITE_MODES;
export const isRewriteMode = (v: unknown): v is RewriteMode => typeof v === "string" && v in REWRITE_MODES;
export const MAX_REWRITE_CHARS = 3000;

/** "Change voice" rewrites towards one voice; Methods are often passive, Introductions and Discussions active. */
export const VOICES = {
  active: { label: "Active", task: "Rewrite sentences in the active voice (\"we enrolled\", \"the study found\") wherever the actor is known or obvious. Change nothing else." },
  passive: { label: "Passive", task: "Rewrite sentences in the passive voice (\"participants were enrolled\"), as is usual in Methods, wherever that reads naturally. Change nothing else." },
} as const;
export type Voice = keyof typeof VOICES;

/** Languages a passage can be translated into. The passage may be in any language. */
export const LANGUAGES = [
  "English", "French", "Spanish", "Portuguese", "Swahili", "Arabic", "Amharic", "German", "Italian", "Dutch", "Russian", "Turkish",
  "Chinese (Simplified)", "Japanese", "Korean", "Hindi", "Indonesian", "Vietnamese",
] as const;

/** The task line for a mode and its option (a voice or a language). Null when the mode needs an option that is missing or unknown. */
export function rewriteTask(mode: RewriteMode, option?: string | null): string | null {
  if (mode === "voice") return option && option in VOICES ? VOICES[option as Voice].task : null;
  if (mode === "translate") {
    const lang = LANGUAGES.find((l) => l === option);
    return lang ? `Translate the passage into ${lang}, as a researcher writing in ${lang} would put it in a journal article or thesis. Use the standard ${lang} term for each technical term and give the original term in brackets the first time when the field usually writes it in English. Keep variable names, and keep every number exactly as written (same digits, same decimal point). If the passage is already in ${lang}, return it unchanged.` : null;
  }
  return REWRITE_MODES[mode].task;
}

export const REWRITE_SYSTEM = `You are an editor helping a student or researcher improve one passage of their own manuscript. You return one rewritten version of the passage.

Rules:
- Preserve the meaning exactly. Do not add, remove or change any fact, number, unit, result, claim or hedge ("may", "suggests").
- Never add citations, author names with years, DOIs, or references of any kind.
- Keep technical terms, variable names and abbreviations as the author wrote them, unless the task is a translation.
- Unless the task is a translation, write in the same language and spelling variety (for example British or American English) as the passage.
- "changes" lists up to 5 short notes on what you changed and why, for the author to learn from. Write them in English unless the passage is in another language.

${EDITING_STYLE}`;

export const RewriteSchema = z.object({
  rewrite: z.string().describe("The rewritten passage, as plain text"),
  changes: z.array(z.string()).max(5).describe("Short notes on what changed and why"),
});

export type RewriteResult = { text: string; changes: string[]; newNumbers: string[]; removedCitations: string[]; canApply: boolean };

/** A rewrite may be applied only if it adds no number and no citation that the original did not have. */
export function verifyRewrite(original: string, out: z.infer<typeof RewriteSchema>, known: KnownRef[]): RewriteResult {
  const red = redactUnverifiedCitations(out.rewrite.trim(), known);
  const had = pool([original]);
  const newNumbers = [...new Set(numbersIn(red.text))].filter((n) => !traced(n, had));
  const tooLong = red.text.length > original.length * 2 + 200;
  return {
    text: red.text, changes: out.changes.map((c) => c.trim()).filter(Boolean).slice(0, 5), newNumbers, removedCitations: red.removed,
    canApply: !!red.text && !newNumbers.length && !red.removed.length && !tooLong,
  };
}

// ---- 2. Reviewing a section ----

export const MAX_SECTION_CHARS = 40_000;

export const REVIEW_SYSTEM = `You review one section of a student's or researcher's own manuscript, the way a careful supervisor would before a meeting. You return specific comments the author can act on.

Rules:
- Each comment is about one specific passage. Quote that passage exactly, copied character for character from the section (a full phrase or sentence, at most 300 characters). Use null only for a comment about the section as a whole.
- Focus on: unclear wording, gaps in the argument, claims that need a source or evidence, structure and order, and inconsistencies inside the section.
- Phrase comments as observations or questions for the author to judge. Never say the work is good, sound, acceptable, approved or rejected, and never give a score or verdict.
- Never name papers, authors, DOIs or references. If a claim needs a source, say so; the author chooses one from their own library.
- Do not rewrite the section. At most 10 comments, most important first.`;

export const REVIEW_KINDS = ["clarity", "argument", "evidence", "structure", "consistency"] as const;
export const ReviewSchema = z.object({
  comments: z.array(z.object({
    kind: z.enum(REVIEW_KINDS),
    quote: z.string().nullable().describe("Words copied exactly from the section, or null for the section as a whole"),
    comment: z.string(),
  })).max(10),
});

export type ReviewComment = { kind: (typeof REVIEW_KINDS)[number]; comment: string; quote: string | null; quoteNotFound: boolean };

export function verifyReview(out: z.infer<typeof ReviewSchema>, sectionText: string, known: KnownRef[]): ReviewComment[] {
  return out.comments.slice(0, 10).flatMap((c) => {
    const comment = redactUnverifiedCitations(c.comment.trim(), known).text;
    if (!comment) return [];
    const asked = c.quote?.trim() ?? "";
    const quote = asked ? locateQuote(sectionText, asked) : null;
    // A quote that is not in the section is dropped: the comment is shown about the whole section instead.
    return [{ kind: c.kind, comment, quote: quote && !quote.includes(" ... ") ? quote : null, quoteNotFound: !!asked && !quote }];
  });
}

// ---- 3. Finding support for a claim ----

export const MAX_CLAIM_CHARS = 1500;

/** A paper found in a public database, by the identifiers needed to fetch and save it again. */
export type FoundWork = { title: string; doi?: string; pmid?: string; openalexId?: string; epmcId?: string; s2Id?: string; source?: string; url?: string; year?: number };

/**
 * A source the model may point to: a saved reference's abstract, a passage of a PDF in the project, or the abstract of a paper found
 * in a public database ("web"), which can only be cited once it is saved to the project.
 */
export type SupportSource = { n: number; kind: "reference" | "pdf" | "web"; refId: string | null; title: string; label: string; text: string; documentId?: string; page?: number; work?: FoundWork; locator?: string };

export const SUPPORT_SYSTEM = `A researcher has written a claim in their manuscript and wants to know which of their OWN saved sources support it. You are given the claim and numbered sources: abstracts of references saved in their project and passages from PDFs in their project.

Rules:
- Only use the numbered sources. Never mention any other paper, author or reference.
- For each source that bears on the claim, give its number, how it relates (supports, partly supports, or contradicts), a quote copied exactly from that source (a full phrase or sentence, at most 300 characters) and a one-sentence note on why.
- Partly means it supports only some of the claim, or a different population, setting or measure. Say which in the note.
- If no source bears on the claim, return no matches. Never stretch a source to fit. At most 6 matches, strongest first.`;

export const SupportSchema = z.object({
  matches: z.array(z.object({
    source: z.number().int(),
    relation: z.enum(["supports", "partly", "contradicts"]),
    quote: z.string(),
    note: z.string(),
  })).max(6),
});

export type SupportMatch = {
  refId: string | null; title: string; label: string; relation: "supports" | "partly" | "contradicts"; quote: string; note: string;
  documentId?: string; page?: number; work?: FoundWork;
  /** The printed page to cite, when it can be worked out from the PDF page (see printedPage). */
  locator?: string;
};

/**
 * The journal page a PDF page shows, when the reference's page range has exactly as many pages as the PDF (so PDF page 1 is the
 * first printed page). "345-52" is read as 345 to 352. Anything else (e-locators, supplements, a PDF with a cover page) gives null:
 * the page is then left for the author to add, rather than guessed.
 */
export function printedPage(pages: string | null | undefined, pageCount: number | null | undefined, pdfPage: number | undefined): string | null {
  const m = /^\s*(\d{1,6})\s*[-\u2013\u2014]\s*(\d{1,6})\s*$/.exec(pages ?? "");
  if (!m || !pageCount || !pdfPage) return null;
  const start = Number(m[1]);
  let end = Number(m[2]);
  if (end < start && m[2].length < m[1].length) end = Number(m[1].slice(0, m[1].length - m[2].length) + m[2]);
  if (end < start || end - start + 1 !== pageCount || pdfPage < 1 || pdfPage > pageCount) return null;
  return String(start + pdfPage - 1);
}

export const SUPPORT_WEB_SYSTEM = `A researcher has written a claim in their manuscript. Nothing in their own library supports it, so they searched public databases. You are given the claim and numbered abstracts of papers found there.

Rules:
- Only use the numbered abstracts. Never mention any other paper, author or reference.
- For each abstract that bears on the claim, give its number, how it relates (supports, partly supports, or contradicts), a quote copied exactly from that abstract (a full phrase or sentence, at most 300 characters) and a one-sentence note on why.
- Partly means it supports only some of the claim, or a different population, setting or measure. Say which in the note.
- An abstract that is only on the same topic does not support the claim. If none bears on it, return no matches. Never stretch a source to fit. At most 6 matches, strongest first.`;

export function buildSupportUser(claim: string, sources: SupportSource[]): string {
  const kind = { reference: "Saved reference (abstract)", pdf: "PDF passage", web: "Paper found online (abstract)" } as const;
  const list = sources.map((s) => `[${s.n}] ${kind[s.kind]}: ${s.label}\n${s.text}`).join("\n\n");
  return `CLAIM:\n${claim}\n\nSOURCES:\n${list}`;
}

export function verifySupport(out: z.infer<typeof SupportSchema>, sources: SupportSource[], known: KnownRef[]): SupportMatch[] {
  const seen = new Set<string>();
  return out.matches.flatMap((m) => {
    const s = sources.find((x) => x.n === m.source);
    if (!s) return [];
    const quote = locateQuote(s.text, m.quote);
    if (!quote) return [];
    const key = `${s.n}:${quote}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ refId: s.refId, title: s.title, label: s.label, relation: m.relation, quote, note: redactUnverifiedCitations(m.note.trim(), known).text, documentId: s.documentId, page: s.page, ...(s.work ? { work: s.work } : {}), ...(s.locator ? { locator: s.locator } : {}) }];
  });
}

// ---- 4. Methods against the protocol ----

export const CONSISTENCY_SYSTEM = `You compare the Methods (or methodology) text of a student's manuscript with their registered study protocol, and list where they disagree, the way a careful examiner would.

Rules:
- Report only real differences: a different design, population, setting, sample size, eligibility criterion, variable, outcome definition, data collection or analysis method; something in the protocol that the Methods leave out; or something in the Methods that the protocol does not mention.
- For each, quote the manuscript and the protocol exactly, copied character for character (a full phrase or sentence, at most 300 characters each). Use null for the side that says nothing.
- Describe the difference neutrally. A change from the protocol may be justified; ask the author to explain or align it. Never judge the study's quality.
- At most 10 items, most important first. If they agree, return no items.`;

export const ConsistencySchema = z.object({
  items: z.array(z.object({
    kind: z.enum(["differs", "missing_in_manuscript", "not_in_protocol"]),
    manuscript_quote: z.string().nullable(),
    protocol_quote: z.string().nullable(),
    issue: z.string(),
  })).max(10),
});

export type ConsistencyItem = { kind: "differs" | "missing_in_manuscript" | "not_in_protocol"; issue: string; manuscriptQuote: string | null; protocolQuote: string | null };

/** Keeps items with at least one quote found word for word; a quote that is not found is dropped from the item. */
export function verifyConsistency(out: z.infer<typeof ConsistencySchema>, methodsText: string, protocolText: string, known: KnownRef[]): { items: ConsistencyItem[]; dropped: number } {
  let dropped = 0;
  const items = out.items.flatMap((i) => {
    const m = i.manuscript_quote?.trim() ? locateQuote(methodsText, i.manuscript_quote) : null;
    const p = i.protocol_quote?.trim() ? locateQuote(protocolText, i.protocol_quote) : null;
    if (!m && !p) { dropped++; return []; }
    return [{ kind: i.kind, issue: redactUnverifiedCitations(i.issue.trim(), known).text, manuscriptQuote: m && !m.includes(" ... ") ? m : null, protocolQuote: p }];
  });
  return { items, dropped };
}

// ---- 5. Drafting a section ----

export const MAX_DRAFT_INSTRUCTIONS = 1000;

/** Material the draft may use. Only reference and pdf sources carry a refId, and only those become citations. */
export type DraftSource = { n: number; kind: "protocol" | "reference" | "pdf" | "table" | "note"; refId: string | null; label: string; text: string; page?: number; locator?: string };

export const DRAFT_SYSTEM = `You draft one section of a student's or researcher's manuscript, using ONLY the numbered material from their own project: their protocol, abstracts of references they saved, passages of PDFs in their project, their reading notes, and the tables in their manuscript. The author will rewrite your draft in their own words; it is a starting point, not finished text.

Rules:
- Write in plain academic prose, in short paragraphs, for the section named. Follow the author's instructions where they fit these rules.
- Split the draft into sentences. For each sentence list the numbers of the sources it relies on. A sentence that states a finding, figure or claim from the literature must list the source it comes from.
- For each reference or PDF source a sentence relies on, give a short quote copied exactly from that source (a phrase or sentence, at most 200 characters) that backs the sentence. The author checks these before accepting the draft.
- List for each sentence only the sources that back that sentence, so each citation stays with its own claim. When figures come from different sources, give them in separate sentences, so each figure is cited to the paper it comes from.
- Use only facts, numbers and results that are in the numbered material. Copy numbers exactly as they appear. Never estimate, round differently or invent data, results, sample sizes or p-values.
- Never write author names with years, DOIs, reference lists or citations in the text. Citations are added from the source numbers you list.
- If the material is not enough for part of the section, say so in "gaps" instead of writing it. Do not pad.
- When an OUTLINE is given, the author chose those points and their order: cover each point once, in that order, grouping closely related points into one paragraph and opening each paragraph with its main point. Add nothing beyond the outline except sentences that link one point to the next. A point the material cannot support goes in "gaps", not in the draft.
- At most 8 paragraphs.

${SCIENTIFIC_STYLE}`;

export const DraftSchema = z.object({
  paragraphs: z.array(z.object({
    sentences: z.array(z.object({
      text: z.string(),
      sources: z.array(z.number().int()).max(6),
      quotes: z.array(z.object({ source: z.number().int(), quote: z.string() })).max(6).optional().describe("For each reference or PDF source used: words copied exactly from it that back the sentence"),
    })).max(12),
  })).max(8),
  gaps: z.array(z.string()).max(6).describe("What the section needs that the material does not cover"),
});

/** Why a citation is there: words found word for word in the source the sentence relies on. */
export type DraftEvidence = { refId: string; label: string; quote: string | null; page?: number };
export type DraftSentence = {
  text: string; refIds: string[]; sourceLabels: string[]; flags: string[];
  /** One entry per cited source: its verified quote, or null when none was found in it. */
  evidence?: DraftEvidence[];
  /** Printed page per cited reference, when the sentence relies on one page of its PDF and that page can be worked out. */
  locators?: Record<string, string>;
};
export type DraftResult = { paragraphs: DraftSentence[][]; gaps: string[] };

export const MAX_OUTLINE_POINTS = 14;
export const MAX_POINT_CHARS = 300;

/** The author's outline as sent to the server: trimmed, non-empty points, each cut to length, at most MAX_OUTLINE_POINTS. */
export function cleanOutline(points: unknown): string[] {
  if (!Array.isArray(points)) return [];
  return points.map((p) => String(p ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_POINT_CHARS)).filter(Boolean).slice(0, MAX_OUTLINE_POINTS);
}

export function buildDraftUser(section: string, instructions: string, sources: DraftSource[], outline: string[] = []): string {
  const list = sources.map((s) => `[${s.n}] (${s.kind}) ${s.label}\n${s.text}`).join("\n\n");
  const plan = outline.length ? `OUTLINE (in this order):\n${outline.map((p, i) => `${i + 1}. ${p}`).join("\n")}\n` : "";
  return `SECTION TO DRAFT: ${section}\n${instructions ? `AUTHOR'S INSTRUCTIONS: ${instructions}\n` : ""}${plan}\nMATERIAL:\n${list}`;
}

/**
 * Checks every sentence: source numbers must exist, citations come only from saved references, citation-shaped text is removed, and
 * each number must appear in the sentence's own sources. A sentence that fails is flagged; flagged sentences are not inserted.
 */
export function verifyDraft(out: z.infer<typeof DraftSchema>, sources: DraftSource[], known: KnownRef[]): DraftResult {
  const paragraphs = out.paragraphs.map((p) => p.sentences.flatMap((s): DraftSentence[] => {
    const checked = checkGrounded(s.text, s.sources, s.quotes ?? [], sources, known);
    return checked ? [checked] : [];
  })).filter((p) => p.length > 0);
  return { paragraphs, gaps: out.gaps.map((g) => redactUnverifiedCitations(g.trim(), known).text).filter(Boolean) };
}

/**
 * One sentence (of a draft) or one point (of a plan) checked against the material it says it relies on. Null when nothing is left
 * after citation-shaped text is removed.
 */
function checkGrounded(raw: string, sourceNums: number[], quotes: { source: number; quote: string }[], sources: DraftSource[], known: KnownRef[]): DraftSentence | null {
  const knownIds = new Set(known.map((k) => k.id));
  const red = redactUnverifiedCitations(raw.trim(), known);
  if (!red.text) return null;
  const flags: string[] = [];
  const used = [...new Set(sourceNums)].map((n) => sources.find((x) => x.n === n)).filter((x): x is DraftSource => !!x);
  if (used.length < new Set(sourceNums).size) flags.push("It names material that does not exist.");
  if (red.removed.length) flags.push(`A citation that is not in your library was removed (${red.removed.join("; ")}).`);
  const nums = numbersIn(red.text, true).filter((n) => !isYear(n));
  const missing = nums.filter((n) => !traced(n, pool(used.map((u) => u.text))));
  if (missing.length) flags.push(`${missing.join(", ")} could not be found in the material this sentence relies on.`);
  const refIds = [...new Set(used.map((u) => u.refId).filter((id): id is string => !!id && knownIds.has(id)))];
  // Quotes are checked against the source they name; one that is not found word for word is shown as missing, never as evidence.
  const cited = used.filter((u) => u.refId && refIds.includes(u.refId) && (u.kind === "reference" || u.kind === "pdf"));
  const evidence: DraftEvidence[] = cited.map((u) => {
    const asked = quotes.filter((q) => q.source === u.n).map((q) => q.quote);
    const quote = asked.map((q) => locateQuote(u.text, q)).find((q): q is string => !!q && !q.includes(" ... ")) ?? null;
    return { refId: u.refId!, label: u.label, quote, ...(u.page ? { page: u.page } : {}) };
  });
  // A page goes into the citation only when every source the sentence uses for that reference is the same page of its PDF.
  const locators: Record<string, string> = {};
  for (const id of refIds) {
    const forRef = used.filter((u) => u.refId === id);
    const locs = new Set(forRef.map((u) => u.locator ?? ""));
    if (locs.size === 1 && forRef[0].locator) locators[id] = forRef[0].locator;
  }
  return { text: red.text, refIds, sourceLabels: used.map((u) => u.label), flags, evidence, ...(Object.keys(locators).length ? { locators } : {}) };
}

// ---- 5a. Ideas for a section, before it is drafted ----

export const IDEA_ROLES = ["context", "evidence", "disagreement", "gap", "aim", "method", "finding", "comparison", "limitation", "implication"] as const;
export type IdeaRole = (typeof IDEA_ROLES)[number];

export const IDEAS_SYSTEM = `You help a student or researcher plan one section of their manuscript before anything is written. From ONLY the numbered material from their own project (their protocol, abstracts of references they saved, passages of PDFs in their project, their reading notes, and the tables in their manuscript), you list the points the section could make, in the order a careful author would make them. The author picks, edits and reorders your points, and the section is then drafted from their choice.

Rules:
- Each idea is one plain sentence stating a point the section would make, at most 35 words. It is a note for planning, not polished prose.
- For each idea list the numbers of the sources it rests on, and for each reference or PDF source give a short quote copied exactly from it (a phrase or sentence, at most 200 characters) that backs the point.
- Every idea must rest on the material. Use only facts and numbers that are in it, copied exactly. Never invent data or results.
- Give each idea one role: context, evidence, disagreement (sources that do not agree), gap (what is not yet known), aim, method, finding, comparison, limitation or implication.
- Give 6 to 12 distinct ideas, ordered as the section named should run (for an Introduction, typically from the wider problem to the gap and the aim). Merge near-duplicates. Where sources disagree, make that an idea of its own.
- In "missing", list up to 6 points a section of this kind usually needs that the material does not cover, so the author can find sources or write them from what they know.
- Never write author names with years, DOIs, reference lists or citations.
- Follow the author's instructions where they fit these rules.`;

export const IdeasSchema = z.object({
  ideas: z.array(z.object({
    point: z.string(),
    role: z.enum(IDEA_ROLES),
    sources: z.array(z.number().int()).max(6),
    quotes: z.array(z.object({ source: z.number().int(), quote: z.string() })).max(6).optional().describe("For each reference or PDF source used: words copied exactly from it that back the point"),
  })).max(MAX_OUTLINE_POINTS),
  missing: z.array(z.string()).max(6).describe("Points the section usually needs that the material does not cover"),
});

/** A planning point: checked like a draft sentence (its numbers, citations and quotes), with its role in the section. */
export type SectionIdea = DraftSentence & { role: IdeaRole };
export type IdeasResult = { ideas: SectionIdea[]; missing: string[] };

export function verifyIdeas(out: z.infer<typeof IdeasSchema>, sources: DraftSource[], known: KnownRef[]): IdeasResult {
  const ideas = out.ideas.flatMap((i): SectionIdea[] => {
    const checked = checkGrounded(i.point, i.sources, i.quotes ?? [], sources, known);
    if (!checked) return [];
    if (!i.sources.length) checked.flags.push("It names no material from your project.");
    return [{ ...checked, role: i.role }];
  });
  return { ideas, missing: out.missing.map((m) => redactUnverifiedCitations(m.trim(), known).text).filter(Boolean) };
}

/** Editor paragraphs for the draft's unflagged sentences, each followed by a citation to its saved references. */
export function draftToNodes(draft: DraftResult): DocNode[] {
  return draft.paragraphs.flatMap((p) => {
    const content: DocNode[] = [];
    for (const s of p) {
      if (s.flags.length) continue;
      if (content.length) content.push({ type: "text", text: " " });
      // The citation goes inside the sentence: after its last word, before the full stop and any closing quote or bracket.
      const { body: text, end: stop } = citeSplit(s.text);
      const end = stop || ".";
      if (s.refIds.length) {
        content.push({ type: "text", text: `${text} ` });
        content.push({ type: "citation", attrs: { items: s.refIds.map((id): CitationRef => (s.locators?.[id] ? { id, locator: s.locators[id] } : { id })) } });
        content.push({ type: "text", text: end });
      } else content.push({ type: "text", text: `${text}${end}` });
    }
    return content.length ? [{ type: "paragraph", content }] : [];
  });
}

// ---- 6. Next-sentence suggestion (on demand, Ctrl+Space) ----

export const MAX_COMPLETE_BEFORE = 2000;

/** True when the text before the cursor stops mid-sentence, so the suggestion should finish that sentence. */
export function endsMidSentence(before: string): boolean {
  const t = before.trimEnd();
  return t.length > 0 && !/[.!?:;)\]"'”]$/.test(t);
}

/** The last few sentences before the cursor: what the suggestion continues, and the query for finding sources. */
export function tailSentences(before: string, max = 400): string {
  const t = before.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(-max);
  const start = cut.search(/[.!?]\s+\S/);
  return start >= 0 && start < max - 60 ? cut.slice(start + 1).trim() : cut.trim();
}

export const COMPLETE_SYSTEM = `You suggest how the author's passage continues, using ONLY the numbered sources: abstracts of references the author saved and passages of PDFs in their project. The author accepts or rejects your suggestion with one key, so it must be short, accurate and in their voice.

Rules:
- If the passage stops mid-sentence, give ONLY the words that finish that sentence. Otherwise give ONE next sentence.
- At most 45 words. Match the author's tense, person and spelling (British or American).
- Say only what a numbered source says. List the numbers of the sources it relies on. Copy numbers exactly as they appear in the source.
- Never write author names with years, DOIs or citations in the text. Citations are added from the source numbers you list.
- Do not repeat what the passage already says. If no source supports a useful continuation, return an empty text and no sources.

${SCIENTIFIC_STYLE}`;

export const CompleteSchema = z.object({
  text: z.string().describe("The words to add after the cursor, or empty"),
  sources: z.array(z.number().int()).max(4),
});

export type Completion = { text: string; refIds: string[]; sourceLabels: string[]; locators?: Record<string, string> };
export type CompletionOutcome = { suggestion: Completion | null; reason: string | null; searched: number };

export function buildCompleteUser(section: string, before: string, sources: DraftSource[]): string {
  const list = sources.map((s) => `[${s.n}] ${s.label}\n${s.text}`).join("\n\n");
  const how = endsMidSentence(before) ? "The passage stops mid-sentence: finish that sentence." : "Suggest the next sentence.";
  return `${section ? `SECTION: ${section}\n` : ""}PASSAGE BEFORE THE CURSOR:\n${before}\n\n${how}\n\nSOURCES:\n${list}`;
}

/**
 * Keeps a suggestion only if it passes the drafting checks (real sources, no invented citations, every number traced to its own
 * sources) and relies on at least one source, so nothing is suggested that the project's articles do not back.
 */
export function verifyCompletion(out: z.infer<typeof CompleteSchema>, sources: DraftSource[], known: KnownRef[], before: string): Omit<CompletionOutcome, "searched"> {
  const raw = out.text.replace(/\s+/g, " ").trim();
  if (!raw) return { suggestion: null, reason: "Your saved articles do not say anything that continues this passage." };
  const [s] = verifyDraft({ paragraphs: [{ sentences: [{ text: raw, sources: out.sources }] }], gaps: [] }, sources, known).paragraphs[0] ?? [];
  if (!s) return { suggestion: null, reason: "The suggestion only cited a reference that is not in your library, so it was dropped." };
  if (s.flags.length) return { suggestion: null, reason: `The suggestion was dropped: ${s.flags.join(" ")}` };
  if (!s.sourceLabels.length) return { suggestion: null, reason: "The suggestion did not come from your articles, so it was dropped." };
  if (before.replace(/\s+/g, " ").includes(s.text)) return { suggestion: null, reason: "The suggestion repeated your own text." };
  return { suggestion: { text: s.text, refIds: s.refIds, sourceLabels: s.sourceLabels, ...(s.locators ? { locators: s.locators } : {}) }, reason: null };
}

/**
 * Editor content for an accepted suggestion: the words (with a space before them when needed), then a citation before the sentence's
 * final full stop when it relies on saved references. A sentence finished mid-way keeps the author's start.
 */
export function completionNodes(c: Completion, before: string): DocNode[] {
  const lead = before && !/\s$/.test(before) && !/^[,.;:!?)]/.test(c.text) ? " " : "";
  const text = lead + c.text;
  if (!c.refIds.length) return [{ type: "text", text }];
  const { body, end } = citeSplit(text);
  return [
    { type: "text", text: `${body} ` },
    { type: "citation", attrs: { items: c.refIds.map((id): CitationRef => (c.locators?.[id] ? { id, locator: c.locators[id] } : { id })) } },
    ...(end ? [{ type: "text", text: end } as DocNode] : []),
  ];
}

// ---- Retrieval helpers ----

/** Word-overlap score of a text against a query, for ranking saved references' abstracts (which have no embeddings). */
export function overlapScore(query: string, text: string): number {
  const words = (s: string) => new Set((s.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []));
  const q = words(query);
  if (!q.size) return 0;
  const t = words(text);
  let hit = 0;
  for (const w of q) if (t.has(w)) hit++;
  return hit / q.size;
}
