"use server";

import { projectPdfs, projectReferences, rankRefs } from "@/lib/writing/project-material";
import { LIT_REVIEW_BRIEF, LIT_REVIEW_GAP_BRIEF, headingContext, isGapHeading, litReviewTitle, type ReviewVariable } from "@/lib/writing/literature-review";
import { cleanBackground } from "@/lib/protocol/background";
import { sizedObjectives } from "@/lib/protocol/objective-sample-size";
import type { LinkableObjective } from "@/lib/protocol/objective-links";
import Anthropic from "@anthropic-ai/sdk";
import type { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireProject } from "@/lib/collab/access";
import { isUuid, type Capability } from "@/lib/collab/roles";
import { UNTRUSTED_SYSTEM_NOTICE, runAiOperation, wrapUntrusted } from "@/lib/ai";
import { callStructured, type Effort } from "@/lib/ai/structured";
import { knownRefsFor, supabaseProjectData } from "@/lib/assistant/data";
import type { KnownRef } from "@/lib/assistant/citations";
import { allColumns, cleanCells, customColumns } from "@/lib/evidence/model";
import { hybridPassages } from "@/lib/pdf/retrieve";
import { embeddingsEnabled, embedTexts } from "@/lib/pdf/embed";
import { searchAll } from "@/lib/literature/search";
import { LiteratureError, type LitSource, type Work } from "@/lib/literature/types";
import { rankByWordsAndMeaning } from "@/lib/writing/rank";
import { claimTerms, haveFrom, webCandidates, webSources } from "@/lib/writing/support-web";
import {
  buildCompleteUser, buildDraftUser, cleanOutline, docSections, IDEAS_SYSTEM, IdeasSchema, verifyIdeas, type IdeasResult, buildSupportUser, COMPLETE_SYSTEM, CompleteSchema, MAX_COMPLETE_BEFORE, tailSentences, verifyCompletion,
  type CompletionOutcome,
   CONSISTENCY_SYSTEM, ConsistencySchema, DRAFT_SYSTEM, DraftSchema, isRewriteMode, MAX_CLAIM_CHARS,
  MAX_DRAFT_INSTRUCTIONS, MAX_REWRITE_CHARS, MAX_SECTION_CHARS, REVIEW_SYSTEM, ReviewSchema, REWRITE_SYSTEM, rewriteTask,
  printedPage, RewriteSchema, SUPPORT_SYSTEM, SUPPORT_WEB_SYSTEM, SupportSchema, tablesText, verifyConsistency, verifyDraft, verifyReview, verifyRewrite, verifySupport,
  type ConsistencyItem, type DraftResult, type DraftSource, type ReviewComment, type RewriteResult, type SupportMatch, type SupportSource,
} from "@/lib/writing/ai";
import type { Doc } from "@/lib/writing/doc";
import { checklistsFor, getChecklist, isItemStatus, suggestChecklist, type ChecklistId, type ItemStatus } from "@/lib/checklists/data";
import { buildReportingUser, REPORTING_SYSTEM, ReportingSchema, reportingText, verifyReporting, type ReportingResult } from "@/lib/writing/reporting";
import { effortFor, featureFor } from "@/lib/ai/modes";
import { articleTypeFor, getJournal, isJournalId, journalFit, limitsFor } from "@/lib/writing/journals";
import { CUSTOM_JOURNAL_ID, customLimits, parseCustomJournal } from "@/lib/writing/custom-journal";
import { buildJournalReviewUser, JOURNAL_REVIEW_SYSTEM, JournalReviewSchema, MAX_AIMS_CHARS, verifyJournalReview, type JournalReview } from "@/lib/writing/journal-review";
import { collectCitations } from "@/lib/writing/doc";

// AI help in the manuscript editor. Each action: checks the caller's role on the project (through their own session), reads only what
// row-level security lets them read, sends the user's text wrapped as untrusted data, is metered by the AI credit system (feature keys
// writing_*), and checks the model's output against the material it was given (lib/writing/ai.ts) before returning it. Nothing here
// writes to the manuscript: the editor applies what the user accepts.

type Fail = { error: string };
type Ok<T> = { value: T; credits: number };
type Access = Extract<Awaited<ReturnType<typeof requireProject>>, { ok: true }>;

const NO_KEY = "AI writing help is not configured yet (the ANTHROPIC_API_KEY environment variable is missing).";
const oneLine = (s: unknown, max: number) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const validKey = (k: unknown): k is string => typeof k === "string" && k.length >= 8 && k.length <= 100;

async function gate(studyId: string, manuscriptId: string, capability: Capability, key: unknown): Promise<Fail | { a: Access; ms: { id: string; title: string; content: Doc; template?: string }; known: KnownRef[] }> {
  if (!isUuid(studyId) || !isUuid(manuscriptId) || !validKey(key)) return { error: "Invalid request." };
  const a = await requireProject(studyId, capability);
  if (!a.ok) return { error: a.error };
  if (!process.env.ANTHROPIC_API_KEY) return { error: NO_KEY };
  const { data: ms } = await a.supabase.from("manuscripts").select("id, title, content, template").eq("id", manuscriptId).eq("study_id", studyId).maybeSingle();
  if (!ms) return { error: "That manuscript was not found in this project." };
  const known = await knownRefsFor(a.supabase, studyId);
  return { a, ms: ms as { id: string; title: string; content: Doc; template?: string }, known };
}

async function metered<S extends z.ZodType, T>(o: {
  userId: string; studyId: string; feature: string; key: string; system: string; user: string; untrusted: string; schema: S; effort: Effort;
  verify: (out: z.infer<S>) => T;
}): Promise<Ok<T> | Fail> {
  const client = new Anthropic();
  const system = o.system + UNTRUSTED_SYSTEM_NOTICE;
  const outcome = await runAiOperation({
    db: createAdminClient(), userId: o.userId, feature: o.feature, idempotencyKey: o.key, studyId: o.studyId,
    inputChars: system.length + o.user.length, untrustedText: o.untrusted,
    call: async ({ model, maxOutputTokens, signal }) => {
      const r = await callStructured(client, { model, maxTokens: maxOutputTokens, system, user: o.user, schema: o.schema, effort: o.effort, signal });
      return { value: o.verify(r.value), usage: r.usage };
    },
  });
  if (!outcome.ok) return { error: outcome.message };
  return { value: outcome.value, credits: outcome.chargedCredits };
}

// ---- 1. Rewrite a passage ----

export async function rewritePassage(studyId: string, manuscriptId: string, mode: string, text: string, key: string, option?: string | null): Promise<Ok<RewriteResult> | Fail> {
  if (!isRewriteMode(mode)) return { error: "Choose how to rewrite the passage." };
  const task = rewriteTask(mode, option);
  if (!task) return { error: mode === "translate" ? "Choose the language to translate into." : "Choose active or passive voice." };
  const passage = String(text ?? "").trim();
  if (passage.length < 20) return { error: "Select a longer passage (a full sentence or more) to rewrite." };
  if (passage.length > MAX_REWRITE_CHARS) return { error: `Select a shorter passage (up to ${MAX_REWRITE_CHARS.toLocaleString("en-GB")} characters) to rewrite.` };
  const g = await gate(studyId, manuscriptId, "write", key);
  if ("error" in g) return g;
  return metered({
    userId: g.a.userId, studyId, feature: "writing_rewrite", key, system: REWRITE_SYSTEM, effort: "low", schema: RewriteSchema, untrusted: passage,
    user: `TASK: ${task}\n\nPASSAGE:\n${wrapUntrusted(passage)}`,
    verify: (out) => verifyRewrite(passage, out, g.known),
  });
}

// ---- 2. Review a section ----

export async function reviewSection(studyId: string, manuscriptId: string, sectionTitle: string, sectionText: string, key: string, mode: unknown = "standard"): Promise<Ok<ReviewComment[]> | Fail> {
  const title = oneLine(sectionTitle, 200);
  const text = String(sectionText ?? "").trim();
  if (text.length < 200) return { error: "This section is too short to review. Write a paragraph or two first." };
  if (text.length > MAX_SECTION_CHARS) return { error: `This section is over ${MAX_SECTION_CHARS.toLocaleString("en-GB")} characters. Review one of its subsections instead.` };
  const g = await gate(studyId, manuscriptId, "comment", key);
  if ("error" in g) return g;
  return metered({
    userId: g.a.userId, studyId, feature: featureFor("writing_review", mode), key, system: REVIEW_SYSTEM, effort: effortFor("medium", mode), schema: ReviewSchema, untrusted: text,
    user: `MANUSCRIPT: ${oneLine(g.ms.title, 200)}\nSECTION: ${title || "(untitled)"}\n\n${wrapUntrusted(text)}`,
    verify: (out) => verifyReview(out, text, g.known),
  });
}

// ---- 3. Find support for a claim ----

export type SupportOutcome = {
  matches: SupportMatch[];
  searched: { references: number; passages: number };
  /** Saved references with no abstract, which could not be searched. */
  withoutAbstract: number;
};

export async function findSupport(studyId: string, manuscriptId: string, claim: string, key: string): Promise<Ok<SupportOutcome> | Fail> {
  const text = oneLine(claim, MAX_CLAIM_CHARS + 1);
  if (text.length < 15) return { error: "Select the sentence you want to support (at least a few words)." };
  if (text.length > MAX_CLAIM_CHARS) return { error: `Select a shorter passage (up to ${MAX_CLAIM_CHARS.toLocaleString("en-GB")} characters).` };
  const g = await gate(studyId, manuscriptId, "comment", key);
  if ("error" in g) return g;
  const [refs, pdfs] = await Promise.all([projectReferences(g.a.supabase, studyId), projectPdfs(g.a.supabase, studyId)]);
  const refIds = new Set(refs.map((r) => r.id));
  const [ranked, passages] = await Promise.all([rankRefs(text, refs, { limit: 8 }), hybridPassages(g.a.supabase, text, pdfs.map((p) => p.id), 8)]);
  const withoutAbstract = refs.filter((r) => !r.abstract).length;

  const sources: SupportSource[] = [];
  for (const r of ranked) sources.push({ n: sources.length + 1, kind: "reference", refId: r.id, title: r.title, label: r.label, text: r.abstract.slice(0, 2500) });
  for (const p of passages) {
    const pdf = pdfs.find((d) => d.id === p.document_id);
    const refId = pdf?.referenceId && refIds.has(pdf.referenceId) ? pdf.referenceId : null;
    const ref = refId ? refs.find((r) => r.id === refId) : null;
    const locator = ref ? printedPage(ref.pages, pdf?.pageCount, p.page) : null;
    sources.push({ n: sources.length + 1, kind: "pdf", refId, title: ref?.title ?? pdf?.title ?? "PDF", label: `${ref?.label ?? pdf?.title ?? "PDF"}, PDF page ${p.page}`, text: p.text, documentId: p.document_id, page: p.page, ...(locator ? { locator } : {}) });
  }
  const searched = { references: ranked.length, passages: passages.length };
  // Nothing in the project mentions the claim's words or meaning: no AI call, no charge.
  if (!sources.length) return { value: { matches: [], searched, withoutAbstract }, credits: 0 };
  return metered({
    userId: g.a.userId, studyId, feature: "writing_support", key, system: SUPPORT_SYSTEM, effort: "low", schema: SupportSchema,
    untrusted: `${text}\n${sources.map((s) => s.text).join("\n")}`,
    user: wrapUntrusted(buildSupportUser(text, sources)),
    verify: (out) => ({ matches: verifySupport(out, sources, g.known), searched, withoutAbstract }),
  });
}

// ---- 3b. Find support in published papers ----

export type WebSupportOutcome = {
  matches: SupportMatch[];
  /** The words searched, the papers checked, and what was left out before checking. */
  terms: string[]; checked: number; alreadySaved: number; retracted: number; noAbstract: number;
  /** Databases that could not be searched this time. */
  unavailable: string[];
};

const WEB_SOURCES: LitSource[] = ["europepmc", "openalex", "semanticscholar"];
const SOURCE_NAMES: Record<string, string> = { europepmc: "Europe PMC", openalex: "OpenAlex", semanticscholar: "Semantic Scholar" };

/**
 * Searches Europe PMC, OpenAlex and Semantic Scholar for papers on a claim, and checks their abstracts the same way as saved sources:
 * each match quotes its abstract word for word. A paper found this way is never cited directly; the author saves it to the project
 * first (it is fetched again from its source when saved). Papers already saved, retracted, or without an abstract are left out.
 */
export async function findSupportOutside(studyId: string, manuscriptId: string, claim: string, key: string): Promise<Ok<WebSupportOutcome> | Fail> {
  const text = oneLine(claim, MAX_CLAIM_CHARS + 1);
  if (text.length < 15) return { error: "Select the sentence you want to support (at least a few words)." };
  if (text.length > MAX_CLAIM_CHARS) return { error: `Select a shorter passage (up to ${MAX_CLAIM_CHARS.toLocaleString("en-GB")} characters).` };
  const terms = claimTerms(text);
  if (terms.length < 2) return { error: "This passage has too few searchable words. Select a more specific claim." };
  const g = await gate(studyId, manuscriptId, "comment", key);
  if ("error" in g) return g;

  const refs = await projectReferences(g.a.supabase, studyId);
  const unavailable = new Set<string>();
  const run = async (keywords: string) => {
    const r = await searchAll({ keywords, page: 1, excludeRetracted: true }, WEB_SOURCES);
    for (const o of r.perSource ?? []) if (o.error) unavailable.add(SOURCE_NAMES[o.source] ?? o.source);
    return r.works;
  };
  let works: Work[];
  try {
    // All the words first; when that finds little, any of them, ranked by each database's relevance.
    works = await run(terms.join(" "));
    if (works.filter((w) => w.abstract).length < 5) works = [...works, ...(await run(terms.join(" OR ")))];
  } catch (e) {
    return { error: e instanceof LiteratureError ? e.message : "The databases could not be searched right now. Try again in a minute." };
  }
  const c = webCandidates(works, haveFrom(refs));
  const ranked = await rankByWordsAndMeaning(text, c.usable.map((w, i) => ({ id: String(i), text: `${w.title}\n${w.abstract}`, w })), {
    limit: 8, embed: embeddingsEnabled() ? embedTexts : null, fill: true,
  });
  const sources = webSources(ranked.map((x) => x.item.w));
  const base = { terms, checked: sources.length, alreadySaved: c.alreadySaved, retracted: c.retracted, noAbstract: c.noAbstract, unavailable: [...unavailable] };
  if (!sources.length) return { value: { matches: [], ...base }, credits: 0 };
  return metered({
    userId: g.a.userId, studyId, feature: "writing_support", key, system: SUPPORT_WEB_SYSTEM, effort: "low", schema: SupportSchema,
    untrusted: `${text}\n${sources.map((s) => s.text).join("\n")}`,
    user: wrapUntrusted(buildSupportUser(text, sources)),
    verify: (out) => ({ matches: verifySupport(out, sources, g.known), ...base }),
  });
}

// ---- 4. Methods against the protocol ----

export type ConsistencyOutcome = { items: ConsistencyItem[]; dropped: number };

export async function checkMethodsAgainstProtocol(studyId: string, manuscriptId: string, methodsText: string, key: string, mode: unknown = "standard"): Promise<Ok<ConsistencyOutcome> | Fail> {
  const methods = String(methodsText ?? "").trim();
  if (methods.length < 200) return { error: "Write the Methods section first (a few paragraphs), then compare it with the protocol." };
  if (methods.length > MAX_SECTION_CHARS) return { error: `The Methods section is over ${MAX_SECTION_CHARS.toLocaleString("en-GB")} characters. Compare one of its subsections instead.` };
  const g = await gate(studyId, manuscriptId, "comment", key);
  if ("error" in g) return g;
  const protocol = await supabaseProjectData(g.a.supabase).protocolText(studyId);
  if (!protocol) return { error: "This project has no protocol to compare with yet." };
  return metered({
    userId: g.a.userId, studyId, feature: featureFor("writing_consistency", mode), key, system: CONSISTENCY_SYSTEM, effort: effortFor("medium", mode), schema: ConsistencySchema,
    untrusted: methods,
    user: `MANUSCRIPT METHODS:\n${wrapUntrusted(methods)}\n\nPROTOCOL:\n${wrapUntrusted(protocol)}`,
    verify: (out) => verifyConsistency(out, methods, protocol, g.known),
  });
}

// ---- 5. Draft a section ----

/** Whether AI drafting is allowed on this project, and whether the caller may change that (the owner or a supervisor). */
export async function getDraftingSetting(studyId: string): Promise<{ allowed: boolean; canChange: boolean; available: boolean }> {
  if (!isUuid(studyId)) return { allowed: false, canChange: false, available: false };
  const a = await requireProject(studyId, "read");
  if (!a.ok) return { allowed: false, canChange: false, available: false };
  const { data, error } = await a.supabase.from("study_ai_settings").select("drafting_allowed").eq("study_id", studyId).maybeSingle();
  // Until the table exists, drafting follows the plan and credit checks alone, and the switch is not shown.
  if (error) return { allowed: true, canChange: false, available: false };
  return { allowed: data ? data.drafting_allowed !== false : true, canChange: a.role === "owner" || a.role === "reviewer", available: true };
}

export async function setDraftingAllowed(studyId: string, allowed: boolean): Promise<{ error?: string }> {
  if (!isUuid(studyId)) return { error: "Invalid project." };
  const a = await requireProject(studyId, "read");
  if (!a.ok) return { error: a.error };
  if (a.role !== "owner" && a.role !== "reviewer") return { error: "Only the project owner or a supervisor can change this." };
  // Row-level security checks the role again in the database.
  const { error } = await a.supabase.from("study_ai_settings").upsert({ study_id: studyId, drafting_allowed: !!allowed, updated_by: a.userId, updated_at: new Date().toISOString() });
  return error ? { error: "Could not save the setting." } : {};
}

export type DraftMaterial = { protocol: boolean; references: number; passages: number; notes: number; tables: boolean; withoutAbstract: number };
export type DraftOutcome = { draft: DraftResult; material: DraftMaterial };
export type IdeasOutcome = { ideas: IdeasResult; material: DraftMaterial };

const MAX_MATERIAL_CHARS = 60_000;

type Gate = Exclude<Awaited<ReturnType<typeof gate>>, Fail>;

const reviewBrief = (heading: string, brief: string) => `${LIT_REVIEW_BRIEF}${isGapHeading(heading) ? ` ${LIT_REVIEW_GAP_BRIEF}` : ""} ${brief}`.trim();

/** The study's title and design, and the heading's objective with its research question and variables (lib/writing/literature-review.ts). */
async function reviewContext(db: Access["supabase"], studyId: string, heading: string, doc: Doc): Promise<string | null> {
  const { data: v } = await db.from("protocol_versions").select("id, study_title, study_design, background")
    .eq("study_id", studyId).in("status", ["draft", "registered"]).order("version_number", { ascending: false }).limit(1).maybeSingle();
  if (!v) return null;
  const id = (v as { id: string }).id;
  const [{ data: objs }, { data: vars }] = await Promise.all([
    db.from("protocol_objectives").select("*").eq("protocol_version_id", id).order("display_order"),
    db.from("protocol_variables").select("*").eq("protocol_version_id", id).order("display_order"),
  ]);
  const objectives = sizedObjectives((objs ?? []) as LinkableObjective[]).map((o) => ({ label: o.label, ref: o.ref, description: o.description, question: o.research_question ?? null }));
  // The gap heading draws on what the chapter's earlier headings say and on the protocol's stated gap, so the two stay consistent.
  const sections = docSections(doc);
  const at = sections.findIndex((x) => x.title.trim() === heading.trim());
  const earlier = isGapHeading(heading) ? sections.slice(0, at < 0 ? sections.length : at).filter((x) => x.text.trim()).map((x) => `${x.title}\n${x.text}`).join("\n\n") : "";
  return headingContext(heading, { title: String((v as { study_title?: string }).study_title ?? ""), design: (v as { study_design?: string }).study_design ?? null },
    objectives, (vars ?? []) as ReviewVariable[], { protocolGap: cleanBackground((v as { background?: unknown }).background).gap ?? null, earlier });
}

/**
 * The project's own material for a section, numbered for the model: the protocol, this manuscript's tables, reading notes, the saved
 * references that best match `query`, and the PDF passages that match it. Also the references that may be cited.
 */
async function sectionMaterial(g: Gate, studyId: string, query: string, heading?: string): Promise<Fail | { sources: DraftSource[]; material: DraftMaterial; citable: KnownRef[] }> {
  // In a protocol's literature review, the protocol material is the heading and its objective, not the whole protocol (PR 12).
  const isReview = g.ms.template === "literature_review" && !!heading;
  const [protocol, refs, pdfs, { data: ev }, { data: ownColumns }] = await Promise.all([
    isReview ? reviewContext(g.a.supabase, studyId, heading!, g.ms.content) : supabaseProjectData(g.a.supabase).protocolText(studyId),
    projectReferences(g.a.supabase, studyId),
    projectPdfs(g.a.supabase, studyId),
    g.a.supabase.from("study_evidence").select("reference_id, cells").eq("study_id", studyId),
    g.a.supabase.from("study_evidence_columns").select("key, label, help").eq("study_id", studyId).order("created_at", { ascending: true }),
  ]);
  const refIds = new Set(refs.map((r) => r.id));
  const passages = await hybridPassages(g.a.supabase, query, pdfs.map((p) => p.id), 10);
  const tables = tablesText(g.ms.content);

  const sources: DraftSource[] = [];
  let budget = MAX_MATERIAL_CHARS;
  const add = (s: Omit<DraftSource, "n">) => {
    if (budget <= 0 || !s.text.trim()) return;
    const text = s.text.slice(0, Math.min(budget, 8000));
    budget -= text.length;
    sources.push({ ...s, n: sources.length + 1, text });
  };
  if (protocol) add({ kind: "protocol", refId: null, label: "Study protocol", text: protocol });
  if (tables) add({ kind: "table", refId: null, label: "Tables in this manuscript", text: tables });
  const notes = (ev ?? []).map((e) => ({ refId: e.reference_id as string, cells: cleanCells(e.cells) })).filter((n) => refIds.has(n.refId));
  const columns = allColumns(customColumns(ownColumns));
  for (const n of notes.slice(0, 15)) {
    const ref = refs.find((r) => r.id === n.refId)!;
    const text = columns.filter((c) => n.cells[c.id]).map((c) => `${c.label}: ${n.cells[c.id]}`).join("\n");
    add({ kind: "note", refId: n.refId, label: `Your reading notes on ${ref.label}`, text });
  }
  const ranked = await rankRefs(query, refs, { limit: 12, fill: true });
  for (const r of ranked) add({ kind: "reference", refId: r.id, label: r.label, text: `${r.title}\n${r.abstract}` });
  for (const p of passages) {
    const pdf = pdfs.find((d) => d.id === p.document_id);
    const refId = pdf?.referenceId && refIds.has(pdf.referenceId) ? pdf.referenceId : null;
    const ref = refId ? refs.find((r) => r.id === refId) : null;
    const locator = ref ? printedPage(ref.pages, pdf?.pageCount, p.page) : null;
    add({ kind: "pdf", refId, label: `${ref?.label ?? pdf?.title ?? "PDF"}, PDF page ${p.page}`, text: p.text, page: p.page, ...(locator ? { locator } : {}) });
  }
  const material = { protocol: !!protocol, references: ranked.length, passages: passages.length, notes: Math.min(notes.length, 15), tables: !!tables, withoutAbstract: refs.filter((r) => !r.abstract).length };
  if (!sources.length) return { error: "There is nothing in this project to write from yet: add a protocol, saved references with abstracts, PDFs or reading notes first." };
  // Citations may be any reference saved in the project, including those linked from a team library.
  const citable: KnownRef[] = [...g.known, ...refs.filter((r) => !g.known.some((k) => k.id === r.id)).map((r) => ({ id: r.id, families: [] }))];
  return { sources, material, citable };
}

/** Points a section could make, each resting on the project's own material, for the author to pick and order before drafting. */
export async function sectionIdeas(studyId: string, manuscriptId: string, sectionTitle: string, instructions: string, key: string): Promise<Ok<IdeasOutcome> | Fail> {
  const title = oneLine(sectionTitle, 200);
  if (title.length < 3) return { error: "Choose the section to plan." };
  const brief = String(instructions ?? "").trim().slice(0, MAX_DRAFT_INSTRUCTIONS);
  const g = await gate(studyId, manuscriptId, "write", key);
  if ("error" in g) return g;
  const setting = await getDraftingSetting(studyId);
  if (!setting.allowed) return { error: "AI drafting is switched off for this project by its owner or supervisor." };
  const review = g.ms.template === "literature_review";
  const m = await sectionMaterial(g, studyId, `${title}. ${brief}. ${oneLine(g.ms.title, 200)}`, title);
  if ("error" in m) return m;
  return metered({
    userId: g.a.userId, studyId, feature: "writing_ideas", key, system: IDEAS_SYSTEM, effort: "medium", schema: IdeasSchema,
    untrusted: `${brief}\n${m.sources.map((s) => s.text).join("\n")}`,
    user: wrapUntrusted(buildDraftUser(review ? litReviewTitle(title) : title, review ? reviewBrief(title, brief) : brief, m.sources).replace("SECTION TO DRAFT:", "SECTION TO PLAN:")),
    verify: (out) => ({ ideas: verifyIdeas(out, m.sources, m.citable), material: m.material }),
  });
}

/** A first draft of one section from the project's own material. With an outline (the author's chosen points), it follows that outline. */
export async function draftSection(studyId: string, manuscriptId: string, sectionTitle: string, instructions: string, key: string, outline?: string[], mode: unknown = "standard"): Promise<Ok<DraftOutcome> | Fail> {
  const title = oneLine(sectionTitle, 200);
  if (title.length < 3) return { error: "Choose the section to draft." };
  const brief = String(instructions ?? "").trim().slice(0, MAX_DRAFT_INSTRUCTIONS);
  const points = cleanOutline(outline);
  const g = await gate(studyId, manuscriptId, "write", key);
  if ("error" in g) return g;
  const setting = await getDraftingSetting(studyId);
  if (!setting.allowed) return { error: "AI drafting is switched off for this project by its owner or supervisor." };
  // The outline's points steer which references and passages are found, so each point has its material.
  const review = g.ms.template === "literature_review";
  const m = await sectionMaterial(g, studyId, `${title}. ${brief}. ${points.join(" ")} ${oneLine(g.ms.title, 200)}`.slice(0, 4000), title);
  if ("error" in m) return m;
  return metered({
    userId: g.a.userId, studyId, feature: featureFor("writing_draft", mode), key, system: DRAFT_SYSTEM, effort: effortFor("medium", mode), schema: DraftSchema,
    untrusted: `${brief}\n${points.join("\n")}\n${m.sources.map((s) => s.text).join("\n")}`,
    user: wrapUntrusted(buildDraftUser(review ? litReviewTitle(title) : title, review ? reviewBrief(title, brief) : brief, m.sources, points)),
    verify: (out) => ({ draft: verifyDraft(out, m.sources, m.citable), material: m.material }),
  });
}

// ---- 7. Next-sentence suggestion ----

/**
 * Suggests how the passage before the cursor continues, from the saved references and project PDFs that match its last sentences.
 * Only called when the author asks (Ctrl+Space, or the button in the AI panel). Follows the project's drafting switch. With no matching source nothing is charged.
 */
export async function suggestContinuation(studyId: string, manuscriptId: string, sectionTitle: string, beforeText: string, key: string): Promise<Ok<CompletionOutcome> | Fail> {
  const before = String(beforeText ?? "").slice(-MAX_COMPLETE_BEFORE);
  const tail = tailSentences(before);
  if (tail.length < 15) return { error: "Write a sentence or two first, then press Ctrl+Space for a suggestion." };
  const section = oneLine(sectionTitle, 200);
  const g = await gate(studyId, manuscriptId, "write", key);
  if ("error" in g) return g;
  const setting = await getDraftingSetting(studyId);
  if (!setting.allowed) return { error: "AI suggestions are switched off for this project by its owner or supervisor." };

  const query = `${section} ${tail}`;
  const [refs, pdfs] = await Promise.all([projectReferences(g.a.supabase, studyId), projectPdfs(g.a.supabase, studyId)]);
  const refIds = new Set(refs.map((r) => r.id));
  const passages = await hybridPassages(g.a.supabase, query, pdfs.map((p) => p.id), 5);
  const ranked = await rankRefs(query, refs, { limit: 5, minWords: 0.15 });

  const sources: DraftSource[] = [];
  for (const r of ranked) sources.push({ n: sources.length + 1, kind: "reference", refId: r.id, label: r.label, text: `${r.title}\n${r.abstract}`.slice(0, 4000) });
  for (const p of passages) {
    const pdf = pdfs.find((d) => d.id === p.document_id);
    const refId = pdf?.referenceId && refIds.has(pdf.referenceId) ? pdf.referenceId : null;
    const ref = refId ? refs.find((r) => r.id === refId) : null;
    const locator = ref ? printedPage(ref.pages, pdf?.pageCount, p.page) : null;
    sources.push({ n: sources.length + 1, kind: "pdf", refId, label: `${ref?.label ?? pdf?.title ?? "PDF"}, PDF page ${p.page}`, text: p.text.slice(0, 4000), page: p.page, ...(locator ? { locator } : {}) });
  }
  if (!sources.length) return { value: { suggestion: null, reason: "None of your saved articles or project PDFs matches this passage.", searched: 0 }, credits: 0 };
  const citable: KnownRef[] = [...g.known, ...refs.filter((r) => !g.known.some((k) => k.id === r.id)).map((r) => ({ id: r.id, families: [] }))];

  return metered({
    userId: g.a.userId, studyId, feature: "writing_complete", key, system: COMPLETE_SYSTEM, effort: "low", schema: CompleteSchema,
    untrusted: `${before}\n${sources.map((s) => s.text).join("\n")}`,
    user: wrapUntrusted(buildCompleteUser(section, before, sources)),
    verify: (out) => ({ ...verifyCompletion(out, sources, citable, before), searched: sources.length }),
  });
}

// ---- 8. Reporting guideline check ----

export type ReportingSetup = {
  suggested: ChecklistId | null; design: string | null;
  checklists: { id: ChecklistId; name: string; forDesigns: string }[];
  /** The researcher's own marks on the project's checklists, so a check never overwrites one unasked. */
  marks: Record<string, Record<string, ItemStatus>>;
};

/** Which guidelines to offer for this project, the one its protocol's design suggests, and the marks already on its checklists. No AI. */
export async function getReportingSetup(studyId: string): Promise<{ value?: ReportingSetup; error?: string }> {
  if (!isUuid(studyId)) return { error: "Invalid project." };
  const a = await requireProject(studyId, "read");
  if (!a.ok) return { error: a.error };
  const [{ data: version }, { data: rows }] = await Promise.all([
    a.supabase.from("protocol_versions").select("study_design").eq("study_id", studyId).order("version_number", { ascending: false }).limit(1).maybeSingle(),
    a.supabase.from("reporting_checklist_items").select("checklist, item_key, status").eq("study_id", studyId),
  ]);
  const marks: Record<string, Record<string, ItemStatus>> = {};
  for (const r of rows ?? []) if (isItemStatus(r.status)) (marks[r.checklist as string] ??= {})[r.item_key as string] = r.status;
  const design = (version?.study_design as string | null) ?? null;
  return { value: {
    suggested: suggestChecklist(design), design,
    checklists: checklistsFor(new Set(Object.keys(marks))).map((c) => ({ id: c.id, name: c.name, forDesigns: c.forDesigns })),
    marks,
  } };
}

/** Checks the saved manuscript against one reporting guideline, item by item, with a quote from the manuscript for each item it finds. */
export async function checkReporting(studyId: string, manuscriptId: string, checklistId: string, key: string, mode: unknown = "standard"): Promise<Ok<ReportingResult> | Fail> {
  const checklist = getChecklist(String(checklistId ?? ""));
  if (!checklist) return { error: "Choose a reporting guideline." };
  const g = await gate(studyId, manuscriptId, "comment", key);
  if ("error" in g) return g;
  const text = reportingText(g.ms.content);
  if (text.length < 500) return { error: "The manuscript is too short to check yet. Write its main sections first." };
  return metered({
    userId: g.a.userId, studyId, feature: featureFor("writing_reporting", mode), key, system: REPORTING_SYSTEM, effort: effortFor("medium", mode), schema: ReportingSchema, untrusted: text,
    user: wrapUntrusted(buildReportingUser(checklist, oneLine(g.ms.title, 200), text)),
    verify: (out) => verifyReporting(out, checklist, g.ms.content),
  });
}

// ---- Journal fit review ----

/**
 * Reviews the saved manuscript against its target journal: the journal and its limits are read from the manuscript (never from the
 * browser), the limits check is worked out here without AI, and the author's pasted aims and scope go to the model as untrusted text.
 * The checked result is saved on the manuscript, so it is still there when the editor is opened again.
 */
export async function reviewJournalFit(studyId: string, manuscriptId: string, aims: unknown, key: string, mode: unknown = "standard"): Promise<Ok<JournalReview> | Fail> {
  const g = await gate(studyId, manuscriptId, "comment", key);
  if ("error" in g) return g;
  const aimsText = typeof aims === "string" ? aims.trim().slice(0, MAX_AIMS_CHARS) : "";
  const { data: row } = await g.a.supabase.from("manuscripts").select("target_journal, custom_journal").eq("id", manuscriptId).eq("study_id", studyId).maybeSingle();
  const target = row?.target_journal as string | null | undefined;
  const custom = target === CUSTOM_JOURNAL_ID ? parseCustomJournal(row?.custom_journal) : null;
  const listed = isJournalId(target) ? getJournal(target) : undefined;
  if (!listed && !custom) return { error: "Choose the target journal first." };
  const type = articleTypeFor(g.ms.template);
  const limits = listed ? limitsFor(listed, type) : customLimits(custom!);
  const journal = listed?.name ?? custom!.name;
  const text = reportingText(g.ms.content);
  if (text.length < 500) return { error: "The manuscript is too short to review yet. Write its main sections first." };
  const cited = new Set(collectCitations(g.ms.content).flat().map((c) => c.id)).size;
  const fit = limits ? journalFit(g.ms.content, limits, cited, { type, title: g.ms.title }) : [];
  const r = await metered({
    userId: g.a.userId, studyId, feature: featureFor("writing_journal_fit", mode), key, system: JOURNAL_REVIEW_SYSTEM, effort: effortFor("medium", mode),
    schema: JournalReviewSchema, untrusted: `${aimsText}\n${text}`,
    user: wrapUntrusted(buildJournalReviewUser({ journal, type, fit, aims: aimsText, title: oneLine(g.ms.title, 200), text })),
    verify: (out) => verifyJournalReview(out, { doc: g.ms.content, aims: aimsText, journal, type }),
  });
  if ("error" in r) return r;
  // Saved with the service role after the role check above, so a reviewer who may comment but not edit still keeps the result.
  await createAdminClient().from("manuscripts").update({ journal_fit_review: r.value }).eq("id", manuscriptId).eq("study_id", studyId);
  return r;
}
