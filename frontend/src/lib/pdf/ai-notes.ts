// AI answers and paper comparisons saved as notes, and the comparison as a CSV file.
// A note is a snapshot sent back by the browser, so before it is stored every "verified" quote is checked again against the stored text
// of its PDF page (reverify*): a quote that is not there is shown as not verified. Titles and OCR flags come from the database too.

import { z } from "zod";
import { safeCsvField } from "@/lib/csv-safe";
import { quoteOnPage } from "./evidence-quote";
import { foldText } from "./page-highlights";
import { COMPARE_FIELDS, type AskResult, type CompareField, type Passage, type VerifiedCell, type VerifiedPaper, type VerifiedPoint } from "./qa";

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
const page = z.number().int().min(1).max(100_000);
const numbers = z.array(z.string().max(60)).max(50);
const FIELD_IDS = COMPARE_FIELDS.map((f) => f.id) as [CompareField, ...CompareField[]];

const PointSchema = z.object({
  statement: z.string().max(1200), status: z.enum(["verified", "unverified"]), quote: z.string().max(2000).optional(),
  documentId: uuid.optional(), title: z.string().max(300).optional(), page: page.optional(), ocr: z.boolean().optional(), numbersNotInQuote: numbers,
});
const PassageSchema = z.object({ n: z.number().int(), documentId: uuid, title: z.string().max(300), page, text: z.string().max(8000), ocr: z.boolean().optional() });
export const AnswerContentSchema = z.object({ found: z.boolean(), note: z.string().max(600).nullable(), points: z.array(PointSchema).max(40), sources: z.array(PassageSchema).max(30) });

const CellSchema = z.object({
  field: z.enum(FIELD_IDS), label: z.string().max(100), value: z.string().max(1200), status: z.enum(["verified", "unverified", "not_stated"]),
  quote: z.string().max(2000).optional(), page: page.optional(), ocr: z.boolean().optional(), numbersNotInQuote: numbers,
});
const PaperSchema = z.object({ n: z.number().int(), documentId: uuid, title: z.string().max(300), cells: z.array(CellSchema).max(20) });
export const ComparisonContentSchema = z.object({ papers: z.array(PaperSchema).min(2).max(4) });

/** The stored text of a PDF page, and whether any of it came from OCR. */
export type PageText = { text: string; ocr: boolean };
export type PageLookup = (documentId: string, page: number) => PageText | undefined;
export const pageKey = (documentId: string, p: number) => `${documentId}:${p}`;

/** The PDF pages whose text is needed to check a note. */
export function pagesOf(content: AskResult | { papers: VerifiedPaper[] }): { documentId: string; page: number }[] {
  const out = new Map<string, { documentId: string; page: number }>();
  const add = (d?: string, p?: number) => { if (d && p) out.set(pageKey(d, p), { documentId: d, page: p }); };
  if ("papers" in content) for (const paper of content.papers) for (const c of paper.cells) add(paper.documentId, c.page);
  else { for (const p of content.points) add(p.documentId, p.page); for (const s of content.sources) add(s.documentId, s.page); }
  return [...out.values()];
}

function checkQuote(documentId: string | undefined, p: number | undefined, quote: string | undefined, lookup: PageLookup): { quote: string; ocr: boolean } | null {
  if (!documentId || !p || !quote) return null;
  const pt = lookup(documentId, p);
  const found = pt ? quoteOnPage(pt.text, quote) : null;
  return found && pt ? { quote: found, ocr: pt.ocr } : null;
}

export function reverifyAnswer(r: AskResult, lookup: PageLookup, titles: Map<string, string>): AskResult {
  const points: VerifiedPoint[] = r.points.map((p) => {
    const title = p.documentId ? titles.get(p.documentId) ?? p.title : p.title;
    if (p.status !== "verified") return { ...p, title, quote: undefined, ocr: undefined };
    const ok = checkQuote(p.documentId, p.page, p.quote, lookup);
    return ok ? { ...p, title, quote: ok.quote, ocr: ok.ocr || undefined } : { ...p, title, status: "unverified", quote: undefined, ocr: undefined, numbersNotInQuote: [] };
  });
  // A source passage is kept only if it really is text from that page.
  const sources: Passage[] = r.sources.flatMap((s) => {
    const pt = lookup(s.documentId, s.page);
    const fs = foldText(s.text);
    return pt && fs && foldText(pt.text).includes(fs) ? [{ ...s, title: titles.get(s.documentId) ?? s.title, ocr: pt.ocr || undefined }] : [];
  });
  return { found: r.found && points.length > 0, note: r.note, points, sources };
}

export function reverifyComparison(papers: VerifiedPaper[], lookup: PageLookup, titles: Map<string, string>): VerifiedPaper[] {
  return papers.map((paper) => ({
    ...paper,
    title: titles.get(paper.documentId) ?? paper.title,
    cells: paper.cells.map((c): VerifiedCell => {
      if (c.status !== "verified") return { ...c, quote: undefined, ocr: undefined, ...(c.status === "not_stated" ? { page: undefined, numbersNotInQuote: [] } : {}) };
      const ok = checkQuote(paper.documentId, c.page, c.quote, lookup);
      return ok ? { ...c, quote: ok.quote, ocr: ok.ocr || undefined } : { ...c, status: "unverified", quote: undefined, ocr: undefined, numbersNotInQuote: [] };
    }),
  }));
}

/** A title for a saved note: the question, or the papers compared. */
export function noteTitle(kind: "answer" | "comparison", question: string | null, papers: { title: string }[] = []): string {
  const clip = (s: string, n: number) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n - 3).trim()}...` : t; };
  if (kind === "answer") return clip(question || "AI answer", 200) || "AI answer";
  return clip(`Comparison: ${papers.map((p) => clip(p.title, 60)).join(" / ")}`, 200);
}

const STATUS: Record<VerifiedCell["status"], string> = {
  verified: "Verified quote",
  unverified: "Not verified (AI interpretation)",
  not_stated: "Not stated in the retrieved text",
};

/**
 * The comparison as CSV, one row per paper and field: the AI's summary, whether it was verified, and the paper's own words with the PDF
 * page. Every field goes through safeCsvField, so nothing from a PDF or the AI can run as a spreadsheet formula. Starts with a byte-order
 * mark so Excel reads it as UTF-8.
 */
export function comparisonCsv(papers: VerifiedPaper[]): string {
  const header = ["Paper", "Field", "AI summary", "Status", "Quote from the paper", "PDF page", "Text source"];
  const rows = papers.flatMap((p) => p.cells.map((c) => [
    p.title, c.label, c.status === "not_stated" ? "" : c.value, STATUS[c.status],
    c.status === "verified" ? c.quote ?? "" : "", c.status === "verified" && c.page ? String(c.page) : "",
    c.status === "verified" ? (c.ocr ? "OCR (check against the page)" : "PDF text") : "",
  ]));
  return "﻿" + [header, ...rows].map((r) => r.map((v) => safeCsvField(v)).join(",")).join("\r\n") + "\r\n";
}
