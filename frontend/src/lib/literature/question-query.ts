import { z } from "zod";
import { MAX_ADVANCED_QUERY } from "./pubmed";

// A research question in plain words, turned into a search: the AI names the question's concepts with MeSH headings and free-text
// synonyms, every MeSH heading is checked against NLM's MeSH vocabulary before it can go into the query, and the query is built here
// in code from what survived. The researcher edits the query before running it. Shared by the server action and the explorer.

export const QUESTION_MAX = 500;
/** The longest keyword search the explorer accepts, so a question's free-text version fits a combined search. */
export const MAX_KEYWORDS = 1000;

export const CONCEPT_ROLES = ["Population", "Condition", "Intervention", "Exposure", "Comparison", "Outcome", "Setting", "Study design", "Other"] as const;
export type ConceptRole = (typeof CONCEPT_ROLES)[number];

export const QuestionQuerySchema = z.object({
  framework: z.string().describe("The question framework used, for example PICO, PECO, PEO, PICo or SPIDER"),
  concepts: z.array(z.object({
    role: z.enum(CONCEPT_ROLES),
    label: z.string().describe("The concept in a few plain words, for example 'Adults with type 2 diabetes'"),
    mesh: z.array(z.string()).max(5).describe("Exact MeSH descriptor names (main headings) for this concept, as they appear in MeSH, for example 'Diabetes Mellitus, Type 2'. Only descriptors you are sure exist; an empty list is better than a guess. No subheadings or field tags."),
    freeText: z.array(z.string()).max(12).describe("Words and phrases authors use in titles and abstracts for this concept: synonyms, abbreviations, British and American spellings. Use * for truncation after at least 4 letters, for example 'cataract*'. No field tags, brackets or quotes."),
    useInSearch: z.boolean().describe("true when this concept should be one of the search's AND blocks. Usually the population or condition and the intervention or exposure; outcomes and comparisons are usually left out because abstracts often do not mention them."),
  })).max(6),
  note: z.string().nullable().describe("One short sentence for the researcher when the question is ambiguous or a choice was made for them, otherwise null"),
});
export type QuestionQueryOutput = z.infer<typeof QuestionQuerySchema>;

export const QUESTION_QUERY_SYSTEM = `You are a medical information specialist helping a health researcher start a literature search. You are given their research question in plain words.

Do this:
- Choose the question framework that fits: PICO for an intervention, PECO or PEO for an exposure or risk factor, CoCoPop (condition, context, population) for prevalence, PICo or SPIDER for a qualitative question.
- Break the question into its concepts, at most 6. Give each a role and a short label.
- For each concept, give the MeSH descriptors (main headings) that index it in MEDLINE, written exactly as the descriptor name, with its commas and capital letters, for example "Diabetes Mellitus, Type 2" or "Retinopathy of Prematurity". Give a descriptor only when you are sure it exists in MeSH. Never invent one and never give an entry term in place of the heading. Every descriptor is checked against MeSH afterwards and any that does not exist is removed and reported.
- For each concept, give free-text words and phrases authors use in titles and abstracts: synonyms, abbreviations, lay terms, British and American spellings, and truncation with * after at least 4 letters where it helps (for example "cataract*"). Do not repeat the same word in two forms that truncation already covers.
- Mark the concepts that should be AND blocks of the search. Usually two or three: the population or condition and the intervention or exposure, plus a setting when it is central (for example a country). Leave outcomes and comparisons out of the search unless the question is about them, because many abstracts do not name them.
- Write no query yourself, no field tags, no brackets and no Boolean words: the search is assembled from your lists.
- If the text is not a research question, return no concepts.` ;

export function questionQueryUser(question: string, wrap: (s: string) => string): string {
  return `The researcher's question:\n${wrap(question)}`;
}

/** A MeSH heading after the check: found (with MeSH's own spelling), not found, or not checked because MeSH could not be reached. */
export type MeshCheck = { term: string; status: "found" | "missing" | "unchecked"; heading?: string; ui?: string };

export type BuiltConcept = {
  role: ConceptRole;
  label: string;
  mesh: MeshCheck[];
  freeText: string[];
  useInSearch: boolean;
};

export type BuiltQuery = {
  question: string;
  framework: string;
  concepts: BuiltConcept[];
  note: string | null;
  /** PubMed syntax: verified MeSH headings and free text in title and abstract, OR within a concept and AND between concepts. */
  pubmed: string;
  /** The same concepts as free text only, for searching several databases at once. */
  keywords: string;
};

const clip = (s: string, n: number) => s.replace(/\s+/g, " ").trim().slice(0, n).trim();

/**
 * A free-text term made safe for a query: query syntax is removed, Boolean words on their own are dropped, and truncation is kept
 * only at the end of a word with at least 4 letters before it, as PubMed requires. Empty when nothing usable is left.
 */
export function cleanFreeText(raw: string): string {
  let s = clip(String(raw ?? ""), 80).replace(/["\[\](){}:;,|<>=]/g, " ").replace(/\s+/g, " ").trim();
  s = s.split(" ").map((w) => {
    const m = /^([^*]*)\*+$/.exec(w);
    if (m) return m[1].replace(/[^\p{L}\p{N}]/gu, "").length >= 4 ? `${m[1]}*` : m[1];
    return w.replace(/\*/g, "");
  }).filter(Boolean).join(" ");
  if (/^(AND|OR|NOT)$/i.test(s)) return "";
  return /[\p{L}\p{N}]/u.test(s) ? s : "";
}

/** A MeSH descriptor name as typed by the AI, before the check: no field tags, quotes or brackets. */
export function cleanMesh(raw: string): string {
  return clip(String(raw ?? "").replace(/\[[^\]]*\]/g, " ").replace(/["()\[\]*]/g, " "), 120);
}

const dedupe = (xs: string[]) => {
  const seen = new Set<string>();
  return xs.filter((x) => { const k = x.toLowerCase(); if (!x || seen.has(k)) return false; seen.add(k); return true; });
};

/** The concepts as the model gave them, cleaned, before the MeSH check. */
export function cleanConcepts(out: QuestionQueryOutput): { role: ConceptRole; label: string; mesh: string[]; freeText: string[]; useInSearch: boolean }[] {
  return out.concepts.slice(0, 6).map((c) => ({
    role: c.role,
    label: clip(c.label, 80) || c.role,
    mesh: dedupe(c.mesh.map(cleanMesh)).slice(0, 5),
    freeText: dedupe(c.freeText.map(cleanFreeText)).slice(0, 12),
    useInSearch: c.useInSearch,
  })).filter((c) => c.mesh.length || c.freeText.length);
}

const phrase = (t: string) => (t.includes(" ") ? `"${t}"` : t);

/** The concepts that make the search: those marked for it that have at least one usable term. */
const searchBlocks = (concepts: BuiltConcept[], withMesh: boolean) =>
  concepts.filter((c) => c.useInSearch && (c.freeText.length || (withMesh && c.mesh.some((m) => m.status === "found"))));

/** PubMed's query: each concept's verified MeSH headings and its free text in title and abstract, ORed, and the concepts ANDed. */
export function pubmedQuery(concepts: BuiltConcept[]): string {
  const blocks = searchBlocks(concepts, true).map((c) => {
    const terms = [
      ...dedupe(c.mesh.filter((m) => m.status === "found").map((m) => m.heading ?? m.term)).map((h) => `"${h}"[Mesh]`),
      ...c.freeText.map((t) => `${phrase(t)}[tiab]`),
    ];
    return terms.length > 1 ? `(${terms.join(" OR ")})` : terms[0];
  });
  return fitQuery(blocks, MAX_ADVANCED_QUERY);
}

/** The free-text version for a combined search: no field tags and no truncation, which most of the other databases do not read. */
export function keywordQuery(concepts: BuiltConcept[]): string {
  const blocks = searchBlocks(concepts, false).map((c) => {
    const terms = dedupe(c.freeText.map((t) => t.replace(/\*/g, "").trim()).filter(Boolean)).map(phrase);
    return terms.length > 1 ? `(${terms.join(" OR ")})` : terms[0];
  }).filter(Boolean);
  return fitQuery(blocks, MAX_KEYWORDS);
}

/** Joins the blocks with AND. Over the limit, the last terms of the longest blocks are dropped until it fits, never a whole block. */
function fitQuery(blocks: string[], max: number): string {
  let q = blocks.join(" AND ");
  if (q.length <= max) return q;
  const parts = blocks.map((b) => (b.startsWith("(") ? b.slice(1, -1).split(" OR ") : [b]));
  while (q.length > max) {
    const longest = parts.reduce((iMax, p, i) => (p.length > parts[iMax].length ? i : iMax), 0);
    if (parts[longest].length <= 1) break;
    parts[longest].pop();
    q = parts.map((p) => (p.length > 1 ? `(${p.join(" OR ")})` : p[0])).join(" AND ");
  }
  return q.slice(0, max);
}

// MeSH check ------------------------------------------------------------------------------------------------------------------------

/** NLM's MeSH lookup service: descriptors by label. */
export const MESH_LOOKUP = "https://id.nlm.nih.gov/mesh/lookup/descriptor";

type LookupHit = { resource?: unknown; label?: unknown };

const norm = (s: string) => s.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();

/** The descriptor among the lookup's answers whose name is the term (ignoring case and spacing), or null. */
export function matchDescriptor(term: string, hits: unknown): { heading: string; ui?: string } | null {
  if (!Array.isArray(hits)) return null;
  const want = norm(term);
  for (const h of hits as LookupHit[]) {
    if (typeof h?.label !== "string" || norm(h.label) !== want) continue;
    const ui = typeof h.resource === "string" ? /\/(D\d{6,9})$/.exec(h.resource)?.[1] : undefined;
    return { heading: h.label, ui };
  }
  return null;
}

export const meshLookupUrl = (term: string, match: "exact" | "startswith") =>
  `${MESH_LOOKUP}?${new URLSearchParams({ label: term, match, limit: match === "exact" ? "5" : "20" }).toString()}`;

/**
 * Checks MeSH headings against NLM's MeSH lookup, a few at a time. A heading counts as found only when MeSH returns a descriptor with
 * exactly that name (case and spacing aside); anything else is missing. When the lookup cannot be reached, the heading is unchecked,
 * never treated as found.
 */
export async function checkMesh(terms: string[], f: typeof fetch = fetch, timeoutMs = 8000): Promise<Map<string, MeshCheck>> {
  const unique = dedupe(terms.map(cleanMesh)).slice(0, 30);
  const out = new Map<string, MeshCheck>();
  const ask = async (url: string): Promise<unknown> => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await f(url, { headers: { Accept: "application/json", "User-Agent": "ToProt/1.0 (https://www.toprot.org; research reference tool)" }, signal: ctl.signal, cache: "no-store" });
      if (!res.ok) throw new Error(`MeSH lookup ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  };
  const one = async (term: string): Promise<MeshCheck> => {
    try {
      // An exact lookup first; the starts-with lookup also catches a name whose capitals differ from MeSH's.
      const exact = matchDescriptor(term, await ask(meshLookupUrl(term, "exact")));
      const hit = exact ?? matchDescriptor(term, await ask(meshLookupUrl(term, "startswith")));
      return hit ? { term, status: "found", heading: hit.heading, ui: hit.ui } : { term, status: "missing" };
    } catch {
      return { term, status: "unchecked" };
    }
  };
  for (let i = 0; i < unique.length; i += 5) {
    const batch = await Promise.all(unique.slice(i, i + 5).map(one));
    for (const c of batch) out.set(c.term.toLowerCase(), c);
  }
  return out;
}

/** The model's concepts with each MeSH heading's check, and the two queries built from them. */
export function assemble(question: string, out: QuestionQueryOutput, checks: Map<string, MeshCheck>): BuiltQuery {
  const concepts: BuiltConcept[] = cleanConcepts(out).map((c) => ({
    ...c,
    mesh: c.mesh.map((t) => checks.get(t.toLowerCase()) ?? { term: t, status: "unchecked" as const }),
  }));
  return { question, framework: clip(out.framework, 20) || "PICO", concepts, note: out.note ? clip(out.note, 300) : null, pubmed: pubmedQuery(concepts), keywords: keywordQuery(concepts) };
}

/** The same concepts after a new MeSH check, with the queries rebuilt. */
export function recheck(q: BuiltQuery, checks: Map<string, MeshCheck>): BuiltQuery {
  const concepts = q.concepts.map((c) => ({ ...c, mesh: c.mesh.map((m) => checks.get(m.term.toLowerCase()) ?? m) }));
  return { ...q, concepts, pubmed: pubmedQuery(concepts), keywords: keywordQuery(concepts) };
}

/** The note written to the search log with a search built from a question. */
export function questionNote(question: string, edited: boolean): string {
  const q = clip(question, QUESTION_MAX);
  return q ? `Query drafted with AI help from the question "${q}", with MeSH headings checked against MeSH${edited ? ", then edited by the researcher before running" : ""}.` : "";
}
