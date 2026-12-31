import type { SupabaseClient } from "@supabase/supabase-js";
import { hybridPassages } from "@/lib/pdf/retrieve";
import { cleanFrontMatter, sortedAbbreviations, type FrontMatter } from "@/lib/protocol/front-matter";
import { buildInitialSnapshot, type QualitySnapshot } from "@/lib/protocol/quality";
import { rowToRef, type RefRow } from "@/lib/refs/convert";
import { plainText, outline, type Doc } from "@/lib/writing/doc";
import { envFromProcess, searchAll } from "@/lib/literature/search";
import { rankWorks } from "@/lib/literature/rank-results";
import type { Work } from "@/lib/literature/types";
import type { EvidencePaper, EvidenceRef } from "./answer";
import type { KnownRef } from "./citations";
import type { ProjectData } from "./tools";

// ProjectData over Supabase, running with the USER's session, so row-level security decides what the agent can read.

/**
 * The protocol as plain text for the assistant. The list of abbreviations and the operational definitions come from the protocol's
 * front matter, so the assistant reads a project's terms where the researcher keeps them (they once also typed them in a separate
 * Project context page, now removed).
 */
export function protocolToText(s: QualitySnapshot, fm: FrontMatter = {}): string {
  const l: string[] = [];
  const f = (label: string, v: string | number | null | undefined) => l.push(`${label}: ${v === null || v === undefined || v === "" ? "(not provided)" : v}`);
  f("Study title", s.study_title); f("Study design", s.study_design); f("Research question", s.research_question);
  l.push("Objectives:");
  if (s.objectives.length) for (const o of s.objectives) l.push(`  - [${o.objective_type}] ${o.description}`); else l.push("  (none)");
  f("Target population", s.target_population); f("Setting", s.setting);
  if (s.inclusion_criteria.length) l.push(`Inclusion criteria: ${s.inclusion_criteria.join("; ")}`);
  if (s.exclusion_criteria.length) l.push(`Exclusion criteria: ${s.exclusion_criteria.join("; ")}`);
  l.push("Variables:");
  if (s.variables.length) for (const v of s.variables) l.push(`  - ${v.variable_name} (${v.variable_type}, role: ${v.role})`); else l.push("  (none)");
  f("Statistical methods", s.statistical_methods);
  // Earlier drafts only: the builder no longer asks for a separate primary analysis or data sources.
  if (s.primary_analysis) f("Primary analysis", s.primary_analysis);
  f("Significance level", s.significance_level);
  if (s.sample_size_inputs?.design_type) f("Sample size design", s.sample_size_inputs.design_type);
  f("Calculated sample size", s.calculated_sample_size); f("Data collection methods", s.data_collection_methods);
  if (s.data_sources) f("Data sources", s.data_sources);
  f("Data management plan", s.data_management_plan);
  f("Ethical approval body", s.ethical_approval_body); f("Consent process", s.consent_process);
  const abbreviations = sortedAbbreviations(fm);
  if (abbreviations.length) { l.push("Abbreviations:"); for (const a of abbreviations) l.push(`  - ${a.short}: ${a.meaning}`); }
  const definitions = (fm.definitions ?? []).filter((d) => d.term && d.definition);
  if (definitions.length) { l.push("Operational definitions:"); for (const d of definitions) l.push(`  - ${d.term}: ${d.definition}`); }
  return l.join("\n");
}

type Row = Record<string, unknown>;
function toEvidence(row: RefRow & { id?: string }, withAbstract: boolean): EvidenceRef {
  const r = rowToRef(row);
  return {
    id: String(row.id), title: r.title, authors: r.authors.map((a) => a.literal ?? [a.family, a.given].filter(Boolean).join(", ")).filter(Boolean),
    year: r.year ?? null, journal: r.journal ?? null, doi: r.doi ?? null, abstract: withAbstract ? (r.abstract ?? null) : undefined,
  };
}

/** Papers read from one search, and the most of one abstract that is read. */
const PAPERS_PER_SEARCH = 12;
const ABSTRACT_CHARS = 2600;

/** A search result as the assistant reads it, or null when it has no abstract to answer from. */
export function paperFrom(w: Work): EvidencePaper | null {
  const abstract = w.abstract?.replace(/\s+/g, " ").trim().slice(0, ABSTRACT_CHARS);
  if (!abstract || w.isRetracted) return null;
  const families = w.authors.map((a) => a.family || a.literal || "").filter(Boolean);
  const many = (w.authorCount ?? families.length) > 1;
  const link = w.doi ? `https://doi.org/${w.doi}` : w.pmid ? `https://pubmed.ncbi.nlm.nih.gov/${w.pmid}/` : w.landingUrl?.startsWith("https://") ? w.landingUrl : null;
  return {
    id: w.id, label: `${families[0] ?? "Unknown author"}${many ? " et al." : ""}${w.year ? ` (${w.year})` : ""}`, title: w.title, abstract, year: w.year ?? null, journal: w.journal ?? null, families, link,
    record: { source: w.source, title: w.title, ...(w.doi ? { doi: w.doi } : {}), ...(w.pmid ? { pmid: w.pmid } : {}), ...(w.openalexId ? { openalexId: w.openalexId } : {}), ...(w.epmcId ? { epmcId: w.epmcId } : {}), ...(w.s2Id ? { s2Id: w.s2Id } : {}) },
  };
}

export function supabaseProjectData(db: SupabaseClient): ProjectData {
  return {
    async protocolText(studyId) {
      const { data: study } = await db.from("studies").select("current_enrollment").eq("id", studyId).single();
      const { data: version } = await db.from("protocol_versions").select("*").eq("study_id", studyId).in("status", ["draft", "registered"]).order("version_number", { ascending: false }).limit(1).maybeSingle();
      if (!version) return null;
      const [{ data: objectives }, { data: variables }] = await Promise.all([
        db.from("protocol_objectives").select("*").eq("protocol_version_id", version.id).order("display_order"),
        db.from("protocol_variables").select("*").eq("protocol_version_id", version.id).order("display_order"),
      ]);
      return protocolToText(buildInitialSnapshot(version, objectives ?? [], variables ?? [], (study?.current_enrollment as number | null) ?? null), cleanFrontMatter(version.front_matter));
    },
    async references(studyId) {
      const { data } = await db.from("study_references").select("*").eq("study_id", studyId).order("display_order").limit(500);
      return ((data ?? []) as (RefRow & { id: string })[]).map((r) => toEvidence(r, false));
    },
    async reference(studyId, id) {
      const { data } = await db.from("study_references").select("*").eq("study_id", studyId).eq("id", id).maybeSingle();
      return data ? toEvidence(data as RefRow & { id: string }, true) : null;
    },
    async searchPdfs(query, documentIds, limit) {
      // Within a scope: words and meaning (lib/pdf/retrieve.ts). With no scope: word search over every PDF the user can read.
      let rows: { document_id: string; page: number; text: string }[];
      if (documentIds?.length) rows = await hybridPassages(db, query, documentIds, limit);
      else rows = ((await db.rpc("search_pdf_chunks", { p_query: query, p_document_ids: null, p_limit: limit })).data ?? []) as typeof rows;
      const ids = [...new Set(rows.map((r) => r.document_id))];
      const titles = new Map<string, string>();
      if (ids.length) { const { data: docs } = await db.from("pdf_documents").select("id, title").in("id", ids); for (const d of docs ?? []) titles.set(d.id as string, d.title as string); }
      return rows.map((r) => ({ documentId: r.document_id, title: titles.get(r.document_id) ?? "PDF", page: r.page, text: r.text }));
    },
    async pdfs(documentIds) {
      let q = db.from("pdf_documents").select("id, title, page_count").eq("status", "ready").limit(40);
      if (documentIds) q = q.in("id", documentIds);
      const { data } = await q;
      return ((data ?? []) as Row[]).map((d) => ({ id: d.id as string, title: d.title as string, pages: (d.page_count as number | null) ?? null }));
    },
    async searchLiterature(query) {
      try {
        const r = await searchAll({ keywords: query, page: 1, excludeRetracted: true }, ["pubmed", "europepmc", "openalex"], { ...envFromProcess(), rank: rankWorks });
        return r.works.map(paperFrom).filter((p): p is EvidencePaper => !!p).slice(0, PAPERS_PER_SEARCH);
      } catch { return null; }
    },
    async manuscript(studyId, id) {
      const { data } = await db.from("manuscripts").select("id, title, content").eq("study_id", studyId).eq("id", id).maybeSingle();
      if (!data) return null;
      const doc = data.content as Doc;
      return { id: data.id as string, title: data.title as string, text: plainText(doc), headings: outline(doc).map((h) => h.text) };
    },
  };
}

/** Every saved reference of a study in the shape the citation checker needs. Includes DOIs and PMIDs. */
export async function knownRefsFor(db: SupabaseClient, studyId: string | null): Promise<KnownRef[]> {
  if (!studyId) return [];
  const { data } = await db.from("study_references").select("*").eq("study_id", studyId).limit(500);
  return ((data ?? []) as (RefRow & { id: string })[]).map((row) => {
    const r = rowToRef(row);
    return { id: String(row.id), doi: r.doi ?? null, pmid: r.pmid ?? null, year: r.year ?? null, families: r.authors.map((a) => a.family || a.literal || "").filter(Boolean) };
  });
}
