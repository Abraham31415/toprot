import { foldText, MIN_FOLDED } from "./page-highlights";
import { locateQuote } from "./qa";
import { MAX_CELL } from "@/lib/evidence/model";
import type { CompareField } from "./qa";
import type { EvidenceColumn } from "@/lib/evidence/model";

// Sending a passage from a PDF into a reference's evidence notes. The passage must really be on that PDF page: it is checked against the
// page's stored text (the server's own extraction), so a quote in the evidence table is always the paper's words, with its PDF page.

const ELLIPSIS = /\s*(?:\.{3}|…)\s*/;

/**
 * The passage as it appears on the page, or null if it is not there. Exact matching (ignoring case, spaces and typography) gives the
 * document's own words. A selection made on the drawn page can differ from the extracted text in line-end hyphens and spacing, so it is
 * also accepted when every fragment is on the page once spaces and hyphens are ignored; then the user's selection is kept as it was.
 */
export function quoteOnPage(pageText: string, quote: string): string | null {
  const q = quote.replace(/\s+/g, " ").trim();
  if (!q) return null;
  const exact = locateQuote(pageText, q);
  if (exact) return exact;
  const hay = foldText(pageText);
  let from = 0;
  for (const f of q.split(ELLIPSIS).map(foldText).filter(Boolean)) {
    if (f.length < MIN_FOLDED) return null;
    const at = hay.indexOf(f, from);
    if (at < 0) return null;
    from = at + f.length;
  }
  return from > 0 ? q : null;
}

/** One entry for an evidence cell: the quote in quotation marks with its PDF page, and the user's own note on the next line. */
export function evidenceEntry(quote: string, page: number, opts: { note?: string | null; ocr?: boolean } = {}): string {
  const lines = [`"${quote}" (PDF page ${page}${opts.ocr ? ", OCR text: check against the page" : ""})`];
  const note = opts.note?.replace(/\s+/g, " ").trim();
  if (note) lines.push(`Note: ${note}`);
  return lines.join("\n");
}

/** Adds an entry to a cell, after a blank line. Unchanged if the cell already has it; null if it would not fit in a cell. */
export function appendEntry(cell: string | undefined, entry: string, max = MAX_CELL): string | null {
  const cur = (cell ?? "").trim();
  if (cur.includes(entry)) return cur;
  const next = cur ? `${cur}\n\n${entry}` : entry;
  return next.length > max ? null : next;
}

/** The evidence column each row of the AI comparison belongs in. */
export const COMPARE_TO_EVIDENCE: Record<CompareField, EvidenceColumn> = {
  design: "design",
  setting_population: "population",
  sample_size: "population",
  exposure_or_intervention: "exposure",
  outcomes: "outcome",
  main_findings: "findings",
  limitations: "limitations",
};
