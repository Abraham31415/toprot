import { z } from "zod";
import { locateQuote } from "@/lib/pdf/qa";
import { docText } from "./ai";
import type { Doc } from "./doc";
import { ARTICLE_TYPE_LABEL, type ArticleType, type FitItem } from "./journals";

// AI journal fit review: the whole manuscript read against the target journal the way a handling editor screens a submission. It
// gets the journal's name, the article type, the limits check already worked out (lib/writing/journals.ts, no AI) and the aims and
// scope the author pasted in. Its answer is checked here before anyone sees it: a quote counts only when it is found word for word
// in the manuscript (or, for the scope, in the pasted aims and scope); without aims and scope there is no scope verdict. It never
// predicts acceptance, never names references to add, and never states a journal rule it was not given.

export const MAX_AIMS_CHARS = 6000;

export const FIT_AREAS = ["scope", "novelty", "structure", "methods", "results", "title_abstract", "presentation"] as const;
export type FitArea = (typeof FIT_AREAS)[number];
export const FIT_AREA_LABEL: Record<FitArea, string> = {
  scope: "Scope", novelty: "What is new", structure: "Structure", methods: "Methods", results: "Results", title_abstract: "Title and abstract", presentation: "Presentation",
};
export const SCOPE_VERDICTS = ["fits", "partly", "does_not_fit", "unclear"] as const;
export type ScopeVerdict = (typeof SCOPE_VERDICTS)[number];
export const SCOPE_LABEL: Record<ScopeVerdict, string> = { fits: "Fits the scope", partly: "Partly fits", does_not_fit: "Outside the scope", unclear: "Scope not judged" };

export const JOURNAL_REVIEW_SYSTEM = `You screen a researcher's manuscript for one journal before they submit it, the way the journal's handling editor would read it on arrival. You return a short scope judgement and specific comments the author can act on.

You are given: the journal's name, the article type, the result of an automatic check of the journal's limits (word counts, required sections and the like), the journal's aims and scope as the author pasted them (or nothing), and the manuscript.

Scope:
- "verdict": fits, partly, does_not_fit, or unclear. Use unclear when no aims and scope were given, or they say too little to judge.
- "reason": one or two sentences on why.
- "aims_quote": words copied exactly from the aims and scope that your verdict rests on (at most 200 characters), or null.
- "manuscript_quote": words copied exactly from the manuscript that show its topic or contribution (at most 200 characters), or null.

Comments (at most 12, the most important first):
- "area": scope, novelty (whether what is new is clear and stated), structure, methods, results, title_abstract, or presentation.
- "severity": major (likely to lead an editor to return or reject it) or minor.
- "comment": one or two sentences saying exactly what to change.
- "quote": words copied exactly from the manuscript that the comment is about (at most 200 characters), or null.

"strengths": up to 3 short points an editor would see as strengths, each one sentence.

Rules:
- Judge only from what you are given. Do not state any requirement of this journal that is not in the limits check or the aims and scope; say "check the journal's instructions" instead.
- The limits check is already shown to the author. Mention a limit only when it changes what to do, and use its numbers as given.
- Never name, invent or suggest specific references, authors, studies or numbers. You may say that a claim needs a citation.
- Never predict acceptance or give a score.
- Copy quotes exactly, character for character. If you cannot quote, use null.`;

export const JournalReviewSchema = z.object({
  scope: z.object({
    verdict: z.enum(SCOPE_VERDICTS),
    reason: z.string(),
    aims_quote: z.string().nullable(),
    manuscript_quote: z.string().nullable(),
  }),
  comments: z.array(z.object({
    area: z.enum(FIT_AREAS),
    severity: z.enum(["major", "minor"]),
    comment: z.string(),
    quote: z.string().nullable(),
  })).max(20),
  strengths: z.array(z.string()).max(5),
});

export type JournalReviewComment = { area: FitArea; severity: "major" | "minor"; comment: string; quote: string | null; quoteNotFound: boolean };
export type JournalReview = {
  journal: string;
  type: ArticleType;
  /** When the review was made (ISO time). */
  at: string;
  /** True when aims and scope were given for this review. */
  hadAims: boolean;
  scope: { verdict: ScopeVerdict; reason: string; aimsQuote: string | null; manuscriptQuote: string | null };
  comments: JournalReviewComment[];
  strengths: string[];
};

const clip = (s: string, max: number) => s.replace(/\s+/g, " ").trim().slice(0, max);
const found = (haystack: string, q: string | null): string | null => {
  if (!q?.trim()) return null;
  const hit = locateQuote(haystack, q);
  return hit && !hit.includes(" ... ") ? hit : null;
};

export function buildJournalReviewUser(o: { journal: string; type: ArticleType; fit: FitItem[]; aims: string; title: string; text: string }): string {
  const fit = o.fit.length ? o.fit.map((f) => `- ${f.label}: ${f.status}. ${f.detail}`).join("\n") : "- No limits recorded for this journal and article type.";
  const aims = o.aims.trim() ? o.aims.trim().slice(0, MAX_AIMS_CHARS) : "(none given)";
  return `JOURNAL: ${o.journal}\nARTICLE TYPE: ${ARTICLE_TYPE_LABEL[o.type]}\n\nLIMITS CHECK:\n${fit}\n\nAIMS AND SCOPE (pasted by the author):\n${aims}\n\nMANUSCRIPT: ${o.title}\n${o.text}`;
}

/** The model's answer, checked against what it was given. Quotes that are not found word for word are dropped and flagged. */
export function verifyJournalReview(out: z.infer<typeof JournalReviewSchema>, o: { doc: Doc; aims: string; journal: string; type: ArticleType; at?: Date }): JournalReview {
  const full = docText(o.doc);
  const hadAims = !!o.aims.trim();
  const aimsQuote = hadAims ? found(o.aims, out.scope.aims_quote) : null;
  let verdict: ScopeVerdict = out.scope.verdict;
  let reason = clip(out.scope.reason, 500);
  if (!hadAims) {
    verdict = "unclear";
    reason = "Paste the journal's aims and scope to have the topic judged against them.";
  } else if (verdict !== "unclear" && !aimsQuote) {
    reason = `${reason} The words from the aims and scope this rests on could not be found, so judge the scope yourself.`.trim();
  }
  const comments = out.comments.slice(0, 12).map((c): JournalReviewComment => {
    const quote = found(full, c.quote);
    return { area: c.area, severity: c.severity, comment: clip(c.comment, 600), quote, quoteNotFound: !!c.quote?.trim() && !quote };
  }).filter((c) => c.comment);
  // Major comments first, keeping the model's order within each.
  comments.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "major" ? -1 : 1));
  return {
    journal: o.journal, type: o.type, at: (o.at ?? new Date()).toISOString(), hadAims,
    scope: { verdict, reason, aimsQuote, manuscriptQuote: found(full, out.scope.manuscript_quote) },
    comments,
    strengths: out.strengths.slice(0, 3).map((s) => clip(s, 300)).filter(Boolean),
  };
}

const ReviewShape = z.object({
  journal: z.string(), type: z.enum(["original", "case_report", "review"]), at: z.string(), hadAims: z.boolean(),
  scope: z.object({ verdict: z.enum(SCOPE_VERDICTS), reason: z.string(), aimsQuote: z.string().nullable(), manuscriptQuote: z.string().nullable() }),
  comments: z.array(z.object({ area: z.enum(FIT_AREAS), severity: z.enum(["major", "minor"]), comment: z.string(), quote: z.string().nullable(), quoteNotFound: z.boolean() })),
  strengths: z.array(z.string()),
});

/** A saved review, or null when it is missing or not in the expected shape. */
export function parseJournalReview(v: unknown): JournalReview | null {
  const r = ReviewShape.safeParse(v);
  return r.success ? r.data : null;
}
