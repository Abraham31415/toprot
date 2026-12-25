import { z } from "zod";
import { numbersIn, traced, type DraftResult, type DraftSource } from "@/lib/writing/ai";
import { anchorsFrom, type FieldCite } from "./background-cites";
import { FIELD_BRIEF, BACKGROUND_FIELDS, type BackgroundKey, type PaperScope } from "./background";

// AI help for the protocol's Background, problem statement and justification (reorganisation plan, PR 11). Drafting reuses the
// Writing editor's draft model and its checks (lib/writing/ai.ts): only papers filed to the project, every citation matched to a saved
// paper, every number found in the paper the sentence cites. This file holds the parts that need no database, so they can be tested.

export type Place = { country?: string; region?: string };

const fill = (s: string, p: Place) => s.replace("{region}", p.region || "the study's region").replace("{country}", p.country || "the study's country");

/** What to draft for one field, for the model, with the study's region and country filled in. */
export function fieldInstructions(field: BackgroundKey, place: Place): string {
  return `${fill(FIELD_BRIEF[field].draft, place)} Write two to five sentences for this one part of the protocol's background. Use only figures quoted in the papers; where a figure the part needs is not in them, name it in "gaps".`;
}

const STOP = new Set("a an and are as at be by for from in into is of on or the their this to with study among patients specific objective objectives determine assess describe".split(" "));

/** Words to search for papers for one field: the study title's main words, the field's words, and the place for the burden fields. */
/** The main words of a text for a paper search: no short or common words, no repeats, at most `max`. */
export function searchWords(text: string, max = 8): string[] {
  const words = text.toLowerCase().replace(/[^\p{L}\p{N}\s-]+/gu, " ").split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w));
  return [...new Set(words)].slice(0, max);
}

export function findQuery(title: string, field: BackgroundKey, scope: PaperScope, place: Place): string {
  const words = searchWords(title, 6);
  const where = scope === "country" ? place.country : scope === "region" ? place.region : "";
  return [...new Set([...words.slice(0, 6), ...FIELD_BRIEF[field].search.split(" ").filter(Boolean), ...(where ? [where] : [])])].join(" ").trim();
}

export type FieldDraft = {
  text: string;
  /** Saved references the kept sentences cite, to add to the field's citations. */
  refIds: string[];
  /** Which kept sentence cites which references, so each citation is placed inside the sentence it supports. */
  cites: FieldCite[];
  /** Sentences left out because a figure or claim could not be matched to the paper they cite. */
  leftOut: number;
  /** What the field needs that the filed papers do not give, for the author to fill. */
  gaps: string[];
};

const isYear = (n: string) => /^\d{4}$/.test(n) && Number(n) >= 1900 && Number(n) <= 2100;

/**
 * The checked draft as one field's text. A sentence is kept only when the Writing checks raised nothing, and every number in it is
 * found in a paper (a saved reference's abstract or a filed PDF's passage) that the sentence relies on, never in the study's own
 * details alone. So no figure in the field comes from anywhere but a filed paper.
 */
export function draftToField(draft: DraftResult, sources: DraftSource[]): FieldDraft {
  const papers = sources.filter((s) => s.kind === "reference" || s.kind === "pdf");
  const kept: string[] = [];
  const refIds = new Set<string>();
  const cited: DraftResult["paragraphs"][number] = [];
  let leftOut = 0;
  for (const para of draft.paragraphs) {
    const sentences: string[] = [];
    for (const s of para) {
      const own = papers.filter((p) => s.sourceLabels.includes(p.label));
      const pool = own.flatMap((p) => numbersIn(p.text)).map(Number).filter(Number.isFinite);
      const nums = numbersIn(s.text, true).filter((n) => !isYear(n));
      if (s.flags.length || nums.some((n) => !traced(n, pool))) { leftOut++; continue; }
      sentences.push(s.text.trim());
      for (const id of s.refIds) refIds.add(id);
      cited.push({ ...s, text: s.text.trim() });
    }
    if (sentences.length) kept.push(sentences.join(" "));
  }
  return { text: kept.join("\n\n"), refIds: [...refIds], cites: anchorsFrom(cited), leftOut, gaps: draft.gaps };
}

// ---- Checking the gap, problem and justification against the objectives ----

export const CHECK_FIELDS: BackgroundKey[] = ["problem", "gap", "justification"];

export const BACKGROUND_CHECK_SYSTEM = `You check one part of a student's or researcher's study protocol, the way a careful examiner would: whether the problem statement, the gap and the justification fit the study's objectives and research questions.

Look for:
- a gap that no objective addresses, or an objective that answers no stated gap or problem ("not_addressed" / "unjustified");
- a problem statement and a gap that do not match each other ("mismatch");
- a justification that claims more than the objectives can show, or says nothing about who will use the results ("overclaims" / "unclear_use").

Rules:
- Each item names one issue in one or two plain sentences the author can act on.
- Quote the words of the protocol the issue is about, copied exactly (at most 200 characters), from the PROTOCOL text only. Use null when the issue is that something is missing.
- Do not rewrite the protocol, add facts or judge the science. Raise only what is in the text. If the parts fit, return no items.
- At most 8 items.`;

export const CHECK_KINDS = ["not_addressed", "unjustified", "mismatch", "overclaims", "unclear_use"] as const;
export const BackgroundCheckSchema = z.object({
  items: z.array(z.object({ kind: z.enum(CHECK_KINDS), issue: z.string(), quote: z.string().nullable() })).max(8),
});
export type CheckItem = { kind: (typeof CHECK_KINDS)[number]; issue: string; quote: string | null };

export type CheckInput = {
  objectives: { label: string; description: string; question?: string | null }[];
  fields: Partial<Record<BackgroundKey, string>>;
};

export function checkText(input: CheckInput): string {
  const label = (k: BackgroundKey) => BACKGROUND_FIELDS.find((f) => f.key === k)!.label;
  const parts = CHECK_FIELDS.filter((k) => input.fields[k]?.trim()).map((k) => `${label(k)}:\n${input.fields[k]!.trim()}`);
  const objs = input.objectives.map((o) => `${o.label}: ${o.description.trim()}${o.question?.trim() ? `\n  Research question: ${o.question.trim()}` : ""}`);
  return `OBJECTIVES AND RESEARCH QUESTIONS:\n${objs.join("\n")}\n\n${parts.join("\n\n")}`;
}

const norm = (s: string) => s.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, " ").trim();

/** Keeps items with an issue; a quote not found word for word in the protocol text is dropped, never shown as the protocol's words. */
export function verifyBackgroundCheck(out: z.infer<typeof BackgroundCheckSchema>, text: string): { items: CheckItem[]; dropped: number } {
  const hay = norm(text);
  let dropped = 0;
  const items: CheckItem[] = [];
  for (const it of out.items) {
    const issue = it.issue.replace(/\s+/g, " ").trim().slice(0, 500);
    if (!issue) { dropped++; continue; }
    const q = it.quote?.trim() ? it.quote.trim().slice(0, 200) : null;
    const found = q && hay.includes(norm(q)) ? q : null;
    if (q && !found) dropped++;
    items.push({ kind: it.kind, issue, quote: found });
  }
  return { items, dropped };
}
