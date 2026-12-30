"use server";

import Anthropic from "@anthropic-ai/sdk";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";
import { UNTRUSTED_SYSTEM_NOTICE, runAiOperation, wrapUntrusted } from "@/lib/ai";
import { callStructured } from "@/lib/ai/structured";
import { knownRefsFor } from "@/lib/assistant/data";
import type { KnownRef } from "@/lib/assistant/citations";
import { hybridPassages } from "@/lib/pdf/retrieve";
import { filingsForStudy } from "@/lib/pdf/filing";
import { envFromProcess, searchAll } from "@/lib/literature/search";
import { rankWorks } from "@/lib/literature/rank-results";
import { LiteratureError, type LitSource, type Work } from "@/lib/literature/types";
import { normalizeDoi } from "@/lib/refs/model";
import { DRAFT_SYSTEM, DraftSchema, buildDraftUser, printedPage, verifyDraft, type DraftSource, type FoundWork } from "@/lib/writing/ai";
import { foundWork, haveFrom, workLabel } from "@/lib/writing/support-web";
import { projectPdfs, projectReferences, rankRefs } from "@/lib/writing/project-material";
import { BACKGROUND_FIELDS, type BackgroundKey } from "@/lib/protocol/background";
import {
  BACKGROUND_CHECK_SYSTEM, BackgroundCheckSchema, checkText, draftToField, fieldInstructions, verifyBackgroundCheck,
  type CheckInput, type CheckItem, type FieldDraft, type Place,
} from "@/lib/protocol/background-ai";
import { sizedObjectives } from "@/lib/protocol/objective-sample-size";
import { getDraftingSetting } from "../writing/ai-actions";
import { effortFor, featureFor } from "@/lib/ai/modes";

// AI help for the protocol's Background, problem statement and justification (reorganisation plan, PR 11). The same model, checks and
// credits as the Writing editor (feature keys writing_draft and writing_review), but the material is only the papers filed to the
// project: its saved references and the PDFs filed under it. Finding papers searches public databases and costs no credits. Nothing here
// writes to the protocol: the section applies what the author accepts, and saves it as usual.

type Fail = { error: string };
type Ok<T> = { value: T; credits: number };

const NO_KEY = "AI writing help is not configured yet (the ANTHROPIC_API_KEY environment variable is missing).";
const validKey = (k: unknown): k is string => typeof k === "string" && k.length >= 8 && k.length <= 100;
const isField = (f: unknown): f is BackgroundKey => typeof f === "string" && BACKGROUND_FIELDS.some((x) => x.key === f);
const oneLine = (s: unknown, max: number) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const MAX_MATERIAL_CHARS = 50_000;

// ---- 1. Find papers ----

export type FoundPaper = { title: string; label: string; year?: number; snippet: string; hasAbstract: boolean; work: FoundWork };
export type FindOutcome = { papers: FoundPaper[]; alreadySaved: number; retracted: number; unavailable: string[] };

const SOURCES: LitSource[] = ["europepmc", "openalex", "semanticscholar"];
const SOURCE_NAMES: Record<string, string> = { europepmc: "Europe PMC", openalex: "OpenAlex", semanticscholar: "Semantic Scholar" };
const normTitle = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Searches Europe PMC, OpenAlex and Semantic Scholar. Papers already in the project and retracted papers are left out. No credits. */
export async function findBackgroundPapers(studyId: string, keywords: string): Promise<{ value?: FindOutcome; error?: string }> {
  if (!isUuid(studyId)) return { error: "Invalid request." };
  const words = oneLine(keywords, 300);
  if (words.length < 3) return { error: "Type a few words to search for." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { error: a.error };
  const refs = await projectReferences(a.supabase, studyId);
  const have = haveFrom(refs);
  const unavailable = new Set<string>();
  let works: Work[];
  try {
    const r = await searchAll({ keywords: words, page: 1, excludeRetracted: true }, SOURCES, { ...envFromProcess(), rank: rankWorks });
    for (const o of r.perSource ?? []) if (o.error) unavailable.add(SOURCE_NAMES[o.source] ?? o.source);
    works = r.works;
  } catch (e) {
    return { error: e instanceof LiteratureError ? e.message : "The databases could not be searched right now. Try again in a minute." };
  }
  let alreadySaved = 0, retracted = 0;
  const seen = new Set<string>();
  const papers: FoundPaper[] = [];
  for (const w of works) {
    const doi = normalizeDoi(w.doi)?.toLowerCase();
    const k = doi ?? w.pmid ?? normTitle(w.title);
    if (!w.title?.trim() || seen.has(k)) continue;
    seen.add(k);
    if ((doi && have.dois.has(doi)) || (w.pmid && have.pmids.has(w.pmid)) || have.titles.has(normTitle(w.title))) { alreadySaved++; continue; }
    if (w.isRetracted) { retracted++; continue; }
    const abstract = (w.abstract ?? "").replace(/\s+/g, " ").trim();
    papers.push({ title: w.title.slice(0, 300), label: workLabel(w), ...(w.year ? { year: w.year } : {}), snippet: abstract.slice(0, 280), hasAbstract: abstract.length >= 150, work: foundWork(w) });
    if (papers.length >= 15) break;
  }
  return { value: { papers, alreadySaved, retracted, unavailable: [...unavailable] } };
}

// ---- 2. Papers in the user's library not yet filed under this project ----

export async function libraryPapersToFile(studyId: string): Promise<{ papers?: { id: string; title: string }[]; error?: string }> {
  if (!isUuid(studyId)) return { error: "Invalid request." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { error: a.error };
  const [filed, { data }] = await Promise.all([
    filingsForStudy(a.supabase, studyId, { limit: 500 }),
    a.supabase.from("pdf_documents").select("id, title").eq("owner_id", a.userId).order("created_at", { ascending: false }).limit(200),
  ]);
  const inProject = new Set(filed.map((f) => f.documentId));
  return { papers: ((data ?? []) as { id: string; title: string }[]).filter((d) => !inProject.has(d.id)).map((d) => ({ id: d.id, title: d.title })) };
}

// ---- 3. Draft one field ----

type Study = { title: string; design: string; place: Place; objectives: CheckInput["objectives"] };

/** The study's own details the draft is framed by: title, design, where it runs, and its objectives. Never a source of figures. */
async function studyDetails(db: Extract<Awaited<ReturnType<typeof requireProject>>, { ok: true }>["supabase"], studyId: string, place: Place): Promise<Study | null> {
  const { data: v } = await db.from("protocol_versions").select("id, study_title, study_design")
    .eq("study_id", studyId).in("status", ["draft", "registered"]).order("version_number", { ascending: false }).limit(1).maybeSingle();
  if (!v) return null;
  const { data: objs } = await db.from("protocol_objectives").select("*").eq("protocol_version_id", (v as { id: string }).id).order("display_order");
  const objectives = sizedObjectives(((objs ?? []) as { ref?: string | null; objective_type: "primary" | "secondary"; description: string; research_question?: string | null }[]))
    .map((o) => ({ label: o.label, description: o.description, question: o.research_question ?? null }));
  return { title: oneLine((v as { study_title?: string }).study_title, 500), design: oneLine((v as { study_design?: string }).study_design, 200), place, objectives };
}

const cleanPlace = (p: unknown): Place => {
  const x = (p && typeof p === "object" ? p : {}) as Record<string, unknown>;
  return { country: oneLine(x.country, 80) || undefined, region: oneLine(x.region, 80) || undefined };
};

export type DraftFieldOutcome = FieldDraft & { papers: number };

/**
 * Drafts one field only from the papers filed to the project. Off until at least one is filed. Sentences whose figures cannot be found
 * in the paper they cite are left out, and what is missing comes back as gaps for the author to fill.
 */
export async function draftBackgroundField(studyId: string, field: string, placeIn: unknown, key: string, mode: unknown = "standard"): Promise<Ok<DraftFieldOutcome> | Fail> {
  if (!isUuid(studyId) || !isField(field) || !validKey(key)) return { error: "Invalid request." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { error: a.error };
  if (!process.env.ANTHROPIC_API_KEY) return { error: NO_KEY };
  const setting = await getDraftingSetting(studyId);
  if (!setting.allowed) return { error: "AI drafting is switched off for this project by its owner or supervisor." };
  const place = cleanPlace(placeIn);
  const study = await studyDetails(a.supabase, studyId, place);
  if (!study) return { error: "This project has no protocol yet." };

  const brief = fieldInstructions(field, place);
  const label = BACKGROUND_FIELDS.find((f) => f.key === field)!.label;
  const query = `${study.title}. ${label}. ${brief} ${place.country ?? ""} ${place.region ?? ""}`.slice(0, 3000);
  const [refs, pdfs, known] = await Promise.all([projectReferences(a.supabase, studyId), projectPdfs(a.supabase, studyId), knownRefsFor(a.supabase, studyId)]);
  if (!refs.length && !pdfs.length) return { error: "File at least one paper to this project first. The draft is written only from your filed papers." };
  const refIds = new Set(refs.map((r) => r.id));
  const [ranked, passages] = await Promise.all([rankRefs(query, refs, { limit: 10, fill: true }), hybridPassages(a.supabase, query, pdfs.map((p) => p.id), 8)]);

  const sources: DraftSource[] = [];
  let budget = MAX_MATERIAL_CHARS;
  const add = (s: Omit<DraftSource, "n">) => {
    if (budget <= 0 || !s.text.trim()) return;
    const text = s.text.slice(0, Math.min(budget, 8000));
    budget -= text.length;
    sources.push({ ...s, n: sources.length + 1, text });
  };
  const where = [place.country && `Country: ${place.country}`, place.region && `Region: ${place.region}`].filter(Boolean).join("\n");
  add({ kind: "protocol", refId: null, label: "This study (for context only, not a source of figures)", text: [`Title: ${study.title}`, study.design && `Design: ${study.design}`, where, ...study.objectives.map((o) => `${o.label}: ${o.description}`)].filter(Boolean).join("\n") });
  for (const r of ranked) add({ kind: "reference", refId: r.id, label: r.label, text: `${r.title}\n${r.abstract}` });
  for (const p of passages) {
    const pdf = pdfs.find((d) => d.id === p.document_id);
    const refId = pdf?.referenceId && refIds.has(pdf.referenceId) ? pdf.referenceId : null;
    const ref = refId ? refs.find((r) => r.id === refId) : null;
    const locator = ref ? printedPage(ref.pages, pdf?.pageCount, p.page) : null;
    add({ kind: "pdf", refId, label: `${ref?.label ?? pdf?.title ?? "PDF"}, PDF page ${p.page}`, text: p.text, page: p.page, ...(locator ? { locator } : {}) });
  }
  const papers = sources.filter((s) => s.kind !== "protocol").length;
  if (!papers) return { error: "Your filed papers have no abstracts or readable text to write from yet. Add abstracts in References, or file the PDFs." };
  const citable: KnownRef[] = [...known, ...refs.filter((r) => !known.some((k) => k.id === r.id)).map((r) => ({ id: r.id, families: [] }))];

  const system = DRAFT_SYSTEM + UNTRUSTED_SYSTEM_NOTICE;
  const user = wrapUntrusted(buildDraftUser(`Protocol background: ${label}`, brief, sources));
  const client = new Anthropic();
  const outcome = await runAiOperation({
    db: createAdminClient(), userId: a.userId, feature: featureFor("writing_draft", mode), idempotencyKey: key, studyId,
    inputChars: system.length + user.length, untrustedText: sources.map((s) => s.text).join("\n"),
    call: async ({ model, maxOutputTokens, signal }) => {
      const r = await callStructured(client, { model, maxTokens: maxOutputTokens, system, user, schema: DraftSchema, effort: effortFor("medium", mode), signal });
      return { value: { ...draftToField(verifyDraft(r.value, sources, citable), sources), papers }, usage: r.usage };
    },
  });
  if (!outcome.ok) return { error: outcome.message };
  return { value: outcome.value, credits: outcome.chargedCredits };
}

// ---- 4. Check the problem, gap and justification against the objectives ----

export type CheckOutcome = { items: CheckItem[]; dropped: number };

export async function checkBackground(studyId: string, fieldsIn: unknown, key: string, mode: unknown = "standard"): Promise<Ok<CheckOutcome> | Fail> {
  if (!isUuid(studyId) || !validKey(key)) return { error: "Invalid request." };
  const raw = (fieldsIn && typeof fieldsIn === "object" ? fieldsIn : {}) as Record<string, unknown>;
  const fields: CheckInput["fields"] = {};
  for (const k of ["problem", "gap", "justification"] as const) if (typeof raw[k] === "string") fields[k] = String(raw[k]).slice(0, 20000);
  if (!fields.gap?.trim() && !fields.problem?.trim() && !fields.justification?.trim()) return { error: "Write the problem, the gap or the justification first." };
  const a = await requireProject(studyId, "comment");
  if (!a.ok) return { error: a.error };
  if (!process.env.ANTHROPIC_API_KEY) return { error: NO_KEY };
  const study = await studyDetails(a.supabase, studyId, {});
  if (!study?.objectives.length) return { error: "Save your objectives first, so the section can be checked against them." };
  const text = checkText({ objectives: study.objectives, fields });
  const system = BACKGROUND_CHECK_SYSTEM + UNTRUSTED_SYSTEM_NOTICE;
  const user = `PROTOCOL:\n${wrapUntrusted(text)}`;
  const client = new Anthropic();
  const outcome = await runAiOperation({
    db: createAdminClient(), userId: a.userId, feature: featureFor("writing_review", mode), idempotencyKey: key, studyId,
    inputChars: system.length + user.length, untrustedText: text,
    call: async ({ model, maxOutputTokens, signal }) => {
      const r = await callStructured(client, { model, maxTokens: maxOutputTokens, system, user, schema: BackgroundCheckSchema, effort: effortFor("medium", mode), signal });
      return { value: verifyBackgroundCheck(r.value, text), usage: r.usage };
    },
  });
  if (!outcome.ok) return { error: outcome.message };
  return { value: outcome.value, credits: outcome.chargedCredits };
}

