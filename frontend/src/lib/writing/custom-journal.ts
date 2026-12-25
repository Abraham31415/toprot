import { z } from "zod";
import type { JournalLimits } from "./journals";

// "Another journal": a journal that is not in ToProt's list, with the limits the researcher types in from its instructions for
// authors. Nothing here is looked up or guessed: an empty box means the instructions set no limit, and the check says so.
// Saved on the manuscript (manuscripts.custom_journal) with target_journal set to CUSTOM_JOURNAL_ID.

export const CUSTOM_JOURNAL_ID = "custom";

const count = (max: number) => z.number().int().min(1).max(max).nullable();

export const CustomJournalSchema = z.object({
  name: z.string().trim().min(1, "Give the journal's name.").max(200),
  /** An official CSL style id from the style list, or null to keep the manuscript's current style. */
  styleId: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(120).nullable(),
  /** The journal's instructions for authors. */
  url: z.string().trim().max(500).regex(/^https:\/\/[^\s<>"]+$/, "The link must start with https://").nullable(),
  abstractWords: count(5000),
  abstractHeadings: z.array(z.string().trim().min(1).max(80)).max(15),
  words: count(100000),
  references: count(1000),
  displays: count(200),
  keywordsMin: z.number().int().min(0).max(50).nullable(),
  keywordsMax: z.number().int().min(1).max(50).nullable(),
  titleChars: count(2000),
  /** Sections or statements the journal asks for, by their heading. */
  sections: z.array(z.string().trim().min(1).max(120)).max(20),
}).refine((c) => c.keywordsMin === null || c.keywordsMax === null || c.keywordsMin <= c.keywordsMax, { message: "The fewest keywords can't be more than the most.", path: ["keywordsMax"] });

export type CustomJournal = z.infer<typeof CustomJournalSchema>;

export const EMPTY_CUSTOM_JOURNAL: CustomJournal = {
  name: "", styleId: null, url: null, abstractWords: null, abstractHeadings: [], words: null, references: null, displays: null,
  keywordsMin: null, keywordsMax: null, titleChars: null, sections: [],
};

/** The saved value, or null when it is missing or not in the expected shape. */
export function parseCustomJournal(v: unknown): CustomJournal | null {
  const r = CustomJournalSchema.safeParse(v);
  return r.success ? r.data : null;
}

/** The typed-in limits in the form the fit check reads. */
export function customLimits(c: CustomJournal): JournalLimits {
  const u = <T,>(v: T | null): T | undefined => (v === null ? undefined : v);
  const keywords: [number, number?] | undefined = c.keywordsMin === null && c.keywordsMax === null ? undefined
    : c.keywordsMax === null ? [c.keywordsMin ?? 0] : [c.keywordsMin ?? 0, c.keywordsMax];
  return {
    abstract: c.abstractWords !== null || c.abstractHeadings.length ? { words: u(c.abstractWords), headings: c.abstractHeadings.length ? c.abstractHeadings : undefined } : undefined,
    words: u(c.words), references: u(c.references), displays: u(c.displays), keywords, titleChars: u(c.titleChars),
    sections: c.sections.map((title) => ({ title, hint: "The journal's instructions ask for this section." })),
  };
}

/** One item per line or comma, trimmed, without empty items or repeats. */
export function splitList(text: string, by: "line" | "comma"): string[] {
  const parts = text.split(by === "line" ? /\r?\n/ : /[,;\n]/).map((s) => s.trim()).filter(Boolean);
  return [...new Set(parts)];
}
