import { z } from "zod";
import { numbersFound, numbersMissing } from "@/lib/evidence/fill";
import { locateQuote } from "@/lib/pdf/qa";
import { redactUnverifiedCitations, type KnownRef } from "./citations";
import type { LitSource } from "@/lib/literature/types";

// The structured answer the agent must finish with, and the checks that turn it into something safe to show.
// The model proposes sources; this module keeps only those that point at things the agent actually read in this run,
// resolves their details from our own data (never from the model's words), and verifies quotes against the real text.

export const SOURCE_TYPES = ["reference", "pdf", "manuscript", "protocol", "paper"] as const;

export const FinalAnswerSchema = z.object({
  summary: z.string().describe("A direct answer in at most three sentences."),
  blocks: z.array(z.object({
    heading: z.string().nullable(),
    text: z.string().describe("The content of this part of the answer."),
    kind: z.enum(["analysis", "suggestion", "rewrite", "question", "plan"]),
    sources: z.array(z.object({
      type: z.enum(SOURCE_TYPES),
      id: z.string().nullable().describe("The id returned by a tool for this reference, PDF, manuscript or paper; the study id for the protocol."),
      page: z.number().int().nullable().describe("PDF page, for PDFs"),
      quote: z.string().nullable().describe("Words copied exactly from what the tool returned, at most 300 characters"),
    })).max(6),
  })).max(10),
  suggested_searches: z.array(z.string()).max(5).describe("Literature search queries the user could run. Never citations."),
  caveats: z.array(z.string()).max(5),
});
export type FinalAnswer = z.infer<typeof FinalAnswerSchema>;

// ---- What the agent has read (the only things it may cite) ----

export type EvidenceRef = { id: string; title: string; authors: string[]; year?: number | null; journal?: string | null; doi?: string | null; abstract?: string | null };
/** A published paper found by a literature search in this run. Only its title and abstract were read. */
export type EvidencePaper = { id: string; label: string; title: string; abstract: string; year: number | null; journal: string | null; families: string[]; link: string | null; record: PaperRecord };
/** What saving the paper to a project needs: it is fetched again from its database before it is saved. */
export type PaperRecord = { source: LitSource; title: string; doi?: string; pmid?: string; openalexId?: string; epmcId?: string; s2Id?: string };
export type Evidence = {
  papers: Map<string, EvidencePaper>;
  refs: Map<string, EvidenceRef>;
  pdfs: Map<string, { id: string; title: string }>;
  pdfChunks: { documentId: string; page: number; text: string }[];
  manuscripts: Map<string, { id: string; title: string; text: string }>;
  protocol?: { studyId: string; text: string };
};
export const newEvidence = (): Evidence => ({ papers: new Map(), refs: new Map(), pdfs: new Map(), pdfChunks: [], manuscripts: new Map() });

// ---- Verified output ----

export type VerifiedSource = {
  type: (typeof SOURCE_TYPES)[number];
  id: string;
  label: string;
  /** verified = the quote was found in the real text. cited = the thing exists in your project, but no quote was verified. */
  status: "verified" | "cited";
  page?: number;
  quote?: string;
  note?: string;
  /** For a paper found by a literature search: where to read it, and what saving it needs. */
  link?: string;
  record?: PaperRecord;
};
export type VerifiedBlock = { heading: string | null; text: string; kind: FinalAnswer["blocks"][number]["kind"]; sources: VerifiedSource[] };
export type VerifiedAnswer = {
  summary: string;
  blocks: VerifiedBlock[];
  suggestedSearches: string[];
  caveats: string[];
  /** Sources the model named that it never read, removed from the answer. */
  removedSources: number;
  /** Citation-shaped text that was not in the user's saved references, removed from the prose. */
  redactedCitations: string[];
  /** Statements left out because their quote or figures were not found in what was read (strict tasks only). */
  droppedBlocks?: number;
};

const authorLabel = (r: EvidenceRef) => {
  const a = r.authors[0] ? r.authors[0].split(",")[0].trim() : "Unknown author";
  return `${a}${r.authors.length > 1 ? " et al." : ""}${r.year ? ` (${r.year})` : ""}: ${r.title}`.slice(0, 220);
};

function resolveSource(s: FinalAnswer["blocks"][number]["sources"][number], ev: Evidence): VerifiedSource | null {
  const id = s.id ?? "";
  const quote = s.quote?.trim() ? s.quote.trim().slice(0, 600) : undefined;
  const base = (type: VerifiedSource["type"], label: string): VerifiedSource => ({ type, id, label, status: "cited" });
  const checkQuote = (out: VerifiedSource, text: string | null | undefined, what: string): VerifiedSource => {
    if (!quote) return out;
    const found = text ? locateQuote(text, quote) : null;
    return found ? { ...out, status: "verified", quote: found } : { ...out, note: `The quoted words were not found in ${what}, so no quotation is shown.` };
  };
  switch (s.type) {
    case "reference": {
      const r = ev.refs.get(id);
      if (!r) return null;
      const out = base("reference", authorLabel(r));
      return checkQuote(out, r.abstract, r.abstract ? "the saved abstract" : "the saved record (no abstract is stored)");
    }
    case "pdf": {
      const d = ev.pdfs.get(id);
      if (!d) return null;
      const chunks = ev.pdfChunks.filter((c) => c.documentId === id);
      const onPage = s.page ? chunks.filter((c) => c.page === s.page) : [];
      const label = `${d.title}${s.page ? `, PDF page ${s.page}` : ""}`;
      const out: VerifiedSource = { ...base("pdf", label), ...(s.page && onPage.length ? { page: s.page } : {}) };
      if (!quote) return out;
      for (const c of onPage.length ? onPage : chunks) {
        const found = locateQuote(c.text, quote);
        if (found) return { ...out, status: "verified", quote: found, page: c.page, label: `${d.title}, PDF page ${c.page}` };
      }
      return { ...out, note: "The quoted words were not found in the passages the assistant read, so no quotation is shown." };
    }
    case "manuscript": {
      const m = ev.manuscripts.get(id);
      if (!m) return null;
      return checkQuote(base("manuscript", m.title), m.text, "your manuscript");
    }
    case "paper": {
      const p = ev.papers.get(id);
      if (!p) return null;
      const out: VerifiedSource = { ...base("paper", `${p.label}: ${p.title}`.slice(0, 260)), ...(p.link ? { link: p.link } : {}), record: p.record };
      return checkQuote(out, `${p.title}\n${p.abstract}`, "the paper's title or abstract");
    }
    case "protocol": {
      if (!ev.protocol || ev.protocol.studyId !== id) return null;
      return checkQuote(base("protocol", "Your protocol"), ev.protocol.text, "your protocol");
    }
  }
}

/** Everything read from one source, to check figures against. */
function textOf(s: VerifiedSource, ev: Evidence): string {
  switch (s.type) {
    case "paper": { const p = ev.papers.get(s.id); return p ? `${p.label}\n${p.title}\n${p.abstract}` : ""; }
    case "reference": { const r = ev.refs.get(s.id); return r ? `${r.year ?? ""}\n${r.title}\n${r.abstract ?? ""}` : ""; }
    case "pdf": return `${s.label}\n${ev.pdfChunks.filter((c) => c.documentId === s.id).map((c) => c.text).join("\n")}`;
    case "manuscript": return ev.manuscripts.get(s.id)?.text ?? "";
    case "protocol": return ev.protocol?.text ?? "";
  }
}

export const NO_ANSWER = "The papers found do not answer this question. Try asking it in other words, or about a wider population or place.";
export const NO_ANSWER_SAVED = "Your saved papers do not answer this question.";
export const NONE_CONFIRMED = "No statement could be confirmed in the papers read, so none is shown.";

/**
 * A strict answer: only blocks with a quote found in what was read, and whose figures are all in those same sources. The summary is kept
 * only when something is left to rest it on and its figures are in the sources too. Works on an answer that has been verified.
 */
export function onlyConfirmed(a: VerifiedAnswer, ev: Evidence, noAnswer = NO_ANSWER): VerifiedAnswer {
  const blocks = a.blocks.flatMap((b) => {
    const sources = b.sources.filter((s) => s.status === "verified");
    return sources.length && numbersFound(`${b.heading ?? ""} ${b.text}`, sources.map((s) => textOf(s, ev)).join("\n")) ? [{ ...b, sources }] : [];
  });
  const droppedBlocks = a.blocks.length - blocks.length;
  const all = blocks.flatMap((b) => b.sources).map((s) => textOf(s, ev)).join("\n");
  // A sentence of the summary with a figure the papers shown do not give is left out; the rest of it stays.
  const kept = a.summary.split(/(?<=[.!?])\s+(?=\p{Lu})/u).filter((x) => numbersFound(x, all)).join(" ");
  const summary = blocks.length ? kept : droppedBlocks ? NONE_CONFIRMED : noAnswer;
  const every = (type: VerifiedSource["type"], ids: Iterable<string>) => [...ids].map((id) => textOf({ type, id, label: "", status: "cited" }, ev));
  const read = [...every("paper", ev.papers.keys()), ...every("reference", ev.refs.keys()), ...every("pdf", ev.pdfs.keys())].join("\n");
  return { ...a, blocks, summary, droppedBlocks, caveats: a.caveats.filter((c) => numbersFound(c, `${all}\n${read}`)) };
}

/**
 * What would be left out of a strict answer, told to the AI once so it can correct it before anything is removed. Null when nothing
 * would be. The corrected answer goes through the same checks, so this can only add statements that pass them.
 */
export function reviewStrict(raw: FinalAnswer, ev: Evidence, known: KnownRef[]): string | null {
  const v = verifyFinalAnswer({ ...raw, blocks: raw.blocks.filter((b) => b.text.trim()) }, ev, known);
  const problems: string[] = [];
  v.blocks.forEach((b, i) => {
    const name = `Block ${i + 1} ("${b.text.slice(0, 80)}")`, ok = b.sources.filter((s) => s.status === "verified");
    if (!ok.length) { problems.push(`${name}: no quote was found word for word in its source. Copy an exact quote from the title or text you were given.`); return; }
    const missing = numbersMissing(`${b.heading ?? ""} ${b.text}`, ok.map((s) => textOf(s, ev)).join("\n"));
    if (missing.length) problems.push(`${name}: ${missing.slice(0, 6).join(", ")} not found in the sources it quotes. Add the source that gives it, with a quote, or remove the figure.`);
  });
  const missing = numbersMissing(v.summary, v.blocks.flatMap((b) => b.sources).map((s) => textOf(s, ev)).join("\n"));
  if (missing.length) problems.push(`The summary: ${missing.slice(0, 6).join(", ")} not found in the sources of the blocks.`);
  return problems.length ? `These parts would be deleted as they stand:\n- ${problems.slice(0, 8).join("\n- ")}\nCall final_answer once more with the whole answer, these parts corrected and the rest unchanged. Never adjust a figure or a quote to make it fit.` : null;
}

export function verifyFinalAnswer(raw: FinalAnswer, ev: Evidence, known: KnownRef[]): VerifiedAnswer {
  const redacted: string[] = [];
  const clean = (t: string) => { const r = redactUnverifiedCitations(t, known); redacted.push(...r.removed); return r.text; };
  let removedSources = 0;
  const blocks: VerifiedBlock[] = raw.blocks.map((b) => {
    const sources: VerifiedSource[] = [];
    for (const s of b.sources) {
      const r = resolveSource(s, ev);
      if (r) sources.push(r); else removedSources++;
    }
    return { heading: b.heading ? clean(b.heading).slice(0, 200) : null, text: clean(b.text).slice(0, 6000), kind: b.kind, sources };
  });
  return {
    summary: clean(raw.summary).slice(0, 1200),
    blocks: blocks.filter((b) => b.text.trim()),
    suggestedSearches: raw.suggested_searches.map((q) => q.trim().slice(0, 200)).filter(Boolean),
    caveats: raw.caveats.map((c) => clean(c).slice(0, 500)).filter(Boolean),
    removedSources,
    redactedCitations: [...new Set(redacted)],
  };
}

/** Used when the agent stopped before giving a structured answer: plain text, with citation-shaped text removed. */
export function verifiedFromText(text: string, known: KnownRef[], caveat: string): VerifiedAnswer {
  const r = redactUnverifiedCitations(text.trim().slice(0, 6000), known);
  return {
    summary: "",
    blocks: r.text ? [{ heading: null, text: r.text, kind: "analysis", sources: [] }] : [],
    suggestedSearches: [],
    caveats: [caveat],
    removedSources: 0,
    redactedCitations: r.removed,
  };
}
