import { z } from "zod";
import { wrapUntrusted } from "@/lib/ai/untrusted";
import { formatPassages, locateQuote, takeWithinBudget, type Passage } from "@/lib/pdf/qa";
import { EVIDENCE_COLUMNS, MAX_CELL, type EvidenceColumn } from "./model";

// "Fill this row from the PDF": the model proposes a value for each evidence-table column from numbered excerpts of the reference's
// own PDF, and must copy the exact words that support it. Each quote is then looked up in the stored text (locateQuote): a value whose
// quote is not found is dropped, never shown. Nothing here saves anything; the researcher accepts each cell on the page.

/** The columns the AI may propose. "Notes" stays the researcher's own. */
export type FillColumn = Exclude<EvidenceColumn, "notes">;
type FillColumnDef = Extract<(typeof EVIDENCE_COLUMNS)[number], { id: FillColumn }>;
export const FILL_COLUMNS: FillColumnDef[] = EVIDENCE_COLUMNS.filter((c): c is FillColumnDef => c.id !== "notes");
const FILL_IDS = FILL_COLUMNS.map((c) => c.id) as [FillColumn, ...FillColumn[]];

/** Most characters of PDF text sent in one request. */
export const FILL_CHARS = 60_000;
/** Most excerpts sent in one request. */
export const FILL_COUNT = 40;
/** A proposed value longer than this is cut: a table cell is a summary, not a copy of the paper. */
export const MAX_PROPOSAL = Math.min(MAX_CELL, 600);

/** Search wording per column, used to pick excerpts when the whole paper does not fit. */
export const COLUMN_QUERIES: Record<FillColumn, string> = {
  design: "study design methods cohort cross-sectional case-control randomised trial retrospective prospective",
  population: "participants population setting recruited enrolled inclusion criteria hospital country age",
  exposure: "intervention exposure treatment group compared risk factor",
  outcome: "primary outcome secondary outcomes measured assessed defined measure",
  findings: "results found associated significant odds ratio prevalence conclusion",
  limitations: "limitations bias weakness generalisability small sample",
};

export const FILL_SYSTEM = `You help a researcher fill one row of their evidence table from one research paper. You are given numbered excerpts of that paper, with PDF page numbers.

For each column below, write a short value (one or two sentences, or a few words) ONLY if the excerpts state it:
${FILL_COLUMNS.map((c) => `- ${c.id}: ${c.label}`).join("\n")}

Rules:
- Use ONLY the excerpts. Never add facts from your own knowledge or guess what the paper probably did.
- For each value, give the number of the excerpt it comes from and copy the exact words from that excerpt that support it (at least a few words, verbatim; "..." may join two parts of the same excerpt).
- Keep numbers exactly as the excerpt gives them.
- Leave a column out if the excerpts do not state it. An empty result is better than a guess.
- Give at most one value per column.`;

export const FillSchema = z.object({
  cells: z.array(z.object({
    column: z.enum(FILL_IDS).describe("The evidence-table column this value is for."),
    value: z.string().describe("The proposed cell text, in your own short words, stating only what the excerpt says."),
    excerpt: z.number().int().describe("The number of the excerpt the value comes from."),
    quote: z.string().describe("Exact words copied from that excerpt that support the value."),
  })).max(12),
});
export type FillModelOutput = z.infer<typeof FillSchema>;

export type CellProposal = { column: FillColumn; label: string; value: string; quote: string; page: number };
export type FillResult = { proposals: CellProposal[]; dropped: number };

export function buildFillUser(study: { label: string; title: string }, passages: Passage[]): string {
  return wrapUntrusted(`Paper: ${study.label}. ${study.title}\n\nExcerpts:\n\n${formatPassages(passages)}`);
}

type Chunk = { chunk_id: number; page: number; idx: number; text: string };

/**
 * The excerpts to send: the whole paper when it fits, otherwise its opening passages (title and abstract) plus the passages that
 * searches for each column found, in page order, within the budget.
 */
export function pickFillPassages<T extends Chunk>(all: T[], hits: T[], opening = 4): T[] {
  const ordered = [...all].sort((a, b) => a.page - b.page || a.idx - b.idx);
  const total = ordered.reduce((n, c) => n + c.text.length, 0);
  if (total <= FILL_CHARS && ordered.length <= FILL_COUNT) return ordered;
  const seen = new Set<number>();
  const picked: T[] = [];
  for (const c of [...ordered.slice(0, opening), ...hits]) if (!seen.has(c.chunk_id)) { seen.add(c.chunk_id); picked.push(c); }
  // Budget first by priority (opening, then search rank), then show the chosen excerpts in reading order.
  return takeWithinBudget(picked, FILL_CHARS, FILL_COUNT).sort((a, b) => a.page - b.page || a.idx - b.idx);
}

const clip = (s: string, max: number) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length <= max ? t : `${t.slice(0, max - 3).trimEnd()}...`;
};

/**
 * Keeps a proposed value only if its quote is found word for word in the excerpt it cites (or, failing that, in another excerpt of the
 * same paper). The quote and page shown are the stored text's own, never the model's copy. One value per column; columns in table order.
 */
export function verifyFill(out: FillModelOutput, passages: Passage[]): FillResult {
  const byColumn = new Map<FillColumn, CellProposal>();
  let dropped = 0;
  for (const c of out.cells) {
    const value = clip(c.value, MAX_PROPOSAL);
    if (!value || byColumn.has(c.column)) { if (value) dropped++; continue; }
    const cited = passages.find((p) => p.n === c.excerpt);
    let found: { quote: string; page: number } | null = null;
    for (const p of cited ? [cited, ...passages.filter((x) => x !== cited)] : passages) {
      const q = locateQuote(p.text, c.quote);
      if (q) { found = { quote: q, page: p.page }; break; }
    }
    if (!found) { dropped++; continue; }
    const label = FILL_COLUMNS.find((x) => x.id === c.column)!.label;
    byColumn.set(c.column, { column: c.column, label, value, quote: found.quote, page: found.page });
  }
  return { proposals: FILL_COLUMNS.map((c) => byColumn.get(c.id)).filter((p): p is CellProposal => !!p), dropped };
}
