import { z } from "zod";
import { locateQuote } from "@/lib/pdf/qa";
import type { Checklist, ItemStatus } from "@/lib/checklists/data";
import { docSections, docText } from "./ai";
import type { Doc } from "./doc";

// Submission readiness: a reporting guideline (STROBE, CONSORT, PRISMA, STARD, CARE) checked against a manuscript. The model says, item
// by item, whether the manuscript reports it and quotes the words that do. Its answer is checked here before anyone sees it: an item
// counts as reported only when its quote is found word for word in the manuscript, and the section is worked out from where the quote
// is, never taken from the model. Nothing is saved to the project's checklist unless the researcher chooses to.

export const MAX_REPORTING_CHARS = 120_000;

export const REPORTING_STATUSES = ["reported", "partly", "missing", "not_applicable"] as const;
export type ReportingStatus = (typeof REPORTING_STATUSES)[number] | "unsure";

export const REPORTING_SYSTEM = `You check a researcher's manuscript against one reporting guideline, item by item, the way a journal's editorial office or a careful supervisor would before submission. Each item is given by its official number and a short topic; use your knowledge of the official guideline for what the item asks.

For every item:
- "status": reported (the manuscript fully covers what the item asks), partly (some of it is there, something the item asks for is not), missing (nothing in the manuscript covers it), or not_applicable (the item cannot apply to this study, for example blinding in a single-arm study).
- "quote": for reported and partly, words copied exactly from the manuscript that cover the item (a phrase or sentence, at most 200 characters). Otherwise null.
- "note": one short sentence. For partly or missing, say exactly what to add. For reported, say briefly where it is. For not_applicable, say why.

Rules:
- Judge only from the manuscript text given. A protocol or another document does not count.
- Be strict: reported means a reader could find the specific information the item asks for.
- Return every item exactly once, using the item number given.`;

export const ReportingSchema = z.object({
  items: z.array(z.object({
    key: z.string(),
    status: z.enum(REPORTING_STATUSES),
    quote: z.string().nullable(),
    note: z.string(),
  })).max(80),
});

export type ReportingItem = {
  key: string; section: string; topic: string; status: ReportingStatus; note: string;
  /** Words found in the manuscript, or null. */
  quote: string | null;
  /** The manuscript heading the quote is under, worked out from the text. */
  where: string | null;
};
export type ReportingResult = { checklist: string; items: ReportingItem[]; counts: Record<ReportingStatus, number> };

export function buildReportingUser(checklist: Checklist, manuscriptTitle: string, text: string): string {
  const list = checklist.items.map((i) => `${i.key}. [${i.section}] ${i.topic}`).join("\n");
  return `GUIDELINE: ${checklist.name} (${checklist.fullName})\nITEMS:\n${list}\n\nMANUSCRIPT: ${manuscriptTitle}\n${text}`;
}

/** The manuscript as sent for the check: each heading marked, so the model can tell the sections apart. */
export function reportingText(doc: Doc): string {
  const sections = docSections(doc);
  const first = doc.content.findIndex((b) => b.type === "heading");
  const before = docText({ type: "doc", content: first < 0 ? doc.content : doc.content.slice(0, first) }).trim();
  // Top-level sections only: docSections nests subsections inside their parents, so their text would repeat.
  const top = Math.min(...sections.map((s) => s.level), 9);
  const parts = [before, ...sections.filter((s) => s.level === top).map((s) => `## ${s.title}\n${s.text}`)].filter(Boolean);
  return parts.join("\n\n").slice(0, MAX_REPORTING_CHARS);
}

/** The deepest heading whose section contains `quote`. */
function headingOf(doc: Doc, quote: string): string | null {
  let best: { title: string; level: number } | null = null;
  for (const s of docSections(doc)) if (locateQuote(s.text, quote) && (!best || s.level >= best.level)) best = { title: s.title, level: s.level };
  return best?.title ?? null;
}

export function verifyReporting(out: z.infer<typeof ReportingSchema>, checklist: Checklist, doc: Doc): ReportingResult {
  const full = docText(doc);
  const byKey = new Map<string, z.infer<typeof ReportingSchema>["items"][number]>();
  for (const it of out.items) { const k = it.key.trim().replace(/\.$/, ""); if (!byKey.has(k)) byKey.set(k, it); }
  const items = checklist.items.map((ci): ReportingItem => {
    const got = byKey.get(ci.key);
    const base = { key: ci.key, section: ci.section, topic: ci.topic };
    if (!got) return { ...base, status: "unsure", note: "The check did not cover this item. Look for it yourself.", quote: null, where: null };
    const note = got.note.trim().slice(0, 400);
    if (got.status === "missing" || got.status === "not_applicable") return { ...base, status: got.status, note, quote: null, where: null };
    const quote = got.quote ? locateQuote(full, got.quote) : null;
    if (!quote || quote.includes(" ... ")) return { ...base, status: "unsure", note: `${note} The words it was based on could not be found in your text, so check this item yourself.`.trim(), quote: null, where: null };
    return { ...base, status: got.status, note, quote, where: headingOf(doc, quote) };
  });
  const counts: Record<ReportingStatus, number> = { reported: 0, partly: 0, missing: 0, not_applicable: 0, unsure: 0 };
  for (const i of items) counts[i.status]++;
  return { checklist: checklist.id, items, counts };
}

/** How a check result is saved as a mark on the project's checklist. "Partly" is saved as unsure, with the note saying what to add. */
export function markFor(item: ReportingItem): { status: ItemStatus; location: string; note: string } {
  const status: ItemStatus = item.status === "reported" ? "reported" : item.status === "not_applicable" ? "not_applicable" : item.status === "missing" ? "missing" : "unsure";
  return { status, location: (item.where ?? "").slice(0, 200), note: `Manuscript check: ${item.note}`.slice(0, 1000) };
}
