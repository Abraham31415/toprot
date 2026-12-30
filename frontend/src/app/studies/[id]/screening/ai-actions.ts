"use server";

import Anthropic from "@anthropic-ai/sdk";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";
import { UNTRUSTED_SYSTEM_NOTICE, runAiOperation } from "@/lib/ai";
import { callStructured } from "@/lib/ai/structured";
import { shortCitation } from "@/lib/literature/convert";
import { rowToRef, type RefRow } from "@/lib/refs/convert";
import { decodeCodes } from "@/lib/refs/model";
import { buildFtUser, FT_SYSTEM, FtSchema, ftQueries, verifyFullText, type FullTextSuggestion } from "@/lib/review/fulltext-suggest";
import { pdfPassagesFor, type StudyPdf } from "@/lib/review/pdf-passages";
import { buildSuggestUser, criteriaKey, reviewCriteria, SUGGEST_BATCH, SUGGEST_SYSTEM, SuggestSchema, verifySuggestions, type ScreenRecord, type Suggestion } from "@/lib/review/suggest";

// Screening helper. Suggests include, exclude or unsure for up to SUGGEST_BATCH records at title and abstract, checked against the
// review's own criteria (lib/review/suggest.ts). It never records a decision: suggestions are stored for the page to show, and the
// researcher accepts one with the normal screening action. Metered as "screening_suggest" (Claude Haiku 5.5).

/** `busy` is set when the request was turned away only because of the per-minute or at-once limit on AI requests, so it can be sent again shortly. */
export type SuggestResponse = { ok: true; suggestions: Suggestion[]; criteriaKey: string; credits: number } | { ok: false; error: string; busy?: boolean };

export async function suggestScreening(studyId: string, referenceIds: string[], idempotencyKey: string): Promise<SuggestResponse> {
  const ids = [...new Set(Array.isArray(referenceIds) ? referenceIds : [])].filter((x) => typeof x === "string" && isUuid(x));
  if (!isUuid(studyId) || !ids.length || typeof idempotencyKey !== "string" || idempotencyKey.length < 8 || idempotencyKey.length > 100) return { ok: false, error: "Invalid request." };
  if (ids.length > SUGGEST_BATCH) return { ok: false, error: `Ask for at most ${SUGGEST_BATCH} records at a time.` };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false, error: "AI help is not configured yet (the ANTHROPIC_API_KEY environment variable is missing)." };

  const criteria = await reviewCriteria(a.supabase, studyId);
  if (!criteria.length) return { ok: false, error: "Add inclusion and exclusion criteria to the protocol first. Suggestions are checked against them." };
  const { data: refs } = await a.supabase.from("study_references").select("id, title, abstract").eq("study_id", studyId).in("id", ids);
  const byId = new Map((refs ?? []).map((r) => [r.id as string, r]));
  const records: ScreenRecord[] = ids.map((id) => byId.get(id)).filter((r) => r && String(r.title ?? "").trim())
    .map((r, i) => ({ n: i + 1, referenceId: r!.id as string, title: String(r!.title).trim(), abstract: decodeCodes(String(r!.abstract ?? "")) }));
  if (!records.length) return { ok: false, error: "None of those records has a title to screen." };

  const system = SUGGEST_SYSTEM + UNTRUSTED_SYSTEM_NOTICE;
  const user = buildSuggestUser(criteria, records);
  const client = new Anthropic();
  const outcome = await runAiOperation({
    db: createAdminClient(), userId: a.userId, feature: "screening_suggest", idempotencyKey, studyId,
    inputChars: system.length + user.length, untrustedText: records.map((r) => `${r.title}\n${r.abstract}`).join("\n"),
    call: async ({ model, maxOutputTokens, signal }) => {
      const r = await callStructured(client, { model, maxTokens: maxOutputTokens, system, user, schema: SuggestSchema, effort: "low", signal });
      return { value: { suggestions: verifySuggestions(r.value, records, criteria), model }, usage: r.usage };
    },
  });
  if (!outcome.ok) return { ok: false, error: outcome.message, ...(outcome.code === "rate_limited" || outcome.code === "too_many_concurrent" ? { busy: true } : {}) };

  // Kept so a reload shows them without paying again. If this fails the suggestions are still shown on the page.
  const key = criteriaKey(criteria);
  const rows = outcome.value.suggestions.map((s) => ({
    study_id: studyId, reference_id: s.referenceId, suggestion: s.suggestion, reason: s.reason, criteria: s.criteria, quote: s.quote,
    downgraded_from: s.downgradedFrom ?? null, criteria_key: key, model: outcome.value.model, created_by: a.userId, created_at: new Date().toISOString(),
  }));
  if (rows.length) await a.supabase.from("reference_screening_suggestions").upsert(rows, { onConflict: "study_id,reference_id" });
  return { ok: true, suggestions: outcome.value.suggestions, criteriaKey: key, credits: outcome.chargedCredits };
}

// ---- Full text ----

export type FullTextResponse = { ok: true; suggestion: FullTextSuggestion; pdf: StudyPdf; credits: number } | { ok: false; error: string };

/**
 * Suggests include, exclude or unsure for one record at full text, from its own PDF (lib/review/fulltext-suggest.ts). It never records a
 * decision: the suggestion is kept for the person who asked, and they accept it with the normal screening action. Metered as
 * "screening_fulltext_suggest" (Claude Sonnet 5.5, 20270323090000_review_ai_fulltext_rob.sql).
 */
export async function suggestFullText(studyId: string, referenceId: string, idempotencyKey: string): Promise<FullTextResponse> {
  if (!isUuid(studyId) || !isUuid(referenceId) || typeof idempotencyKey !== "string" || idempotencyKey.length < 8 || idempotencyKey.length > 100) return { ok: false, error: "Invalid request." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false, error: "AI help is not configured yet (the ANTHROPIC_API_KEY environment variable is missing)." };
  const criteria = await reviewCriteria(a.supabase, studyId);
  if (!criteria.length) return { ok: false, error: "Add inclusion and exclusion criteria to the protocol first. Suggestions are checked against them." };
  const { data: refRow } = await a.supabase.from("study_references").select("*").eq("id", referenceId).eq("study_id", studyId).maybeSingle();
  if (!refRow) return { ok: false, error: "That reference is no longer in this project." };
  const read = await pdfPassagesFor(a.supabase, referenceId, ftQueries(criteria));
  if (!read.ok) return read;

  const r = rowToRef(refRow as RefRow & { id: string });
  const system = FT_SYSTEM + UNTRUSTED_SYSTEM_NOTICE;
  const user = buildFtUser(criteria, { label: shortCitation(r.authors, r.year), title: r.title }, read.passages);
  const client = new Anthropic();
  const outcome = await runAiOperation({
    db: createAdminClient(), userId: a.userId, feature: "screening_fulltext_suggest", idempotencyKey, studyId,
    inputChars: system.length + user.length, untrustedText: read.passages.map((p) => p.text).join("\n"),
    call: async ({ model, maxOutputTokens, signal }) => {
      const res = await callStructured(client, { model, maxTokens: maxOutputTokens, system, user, schema: FtSchema, effort: "medium", signal });
      return { value: { suggestion: verifyFullText(res.value, criteria, read.passages), model }, usage: res.usage };
    },
  });
  if (!outcome.ok) return { ok: false, error: outcome.message };
  const suggestion = outcome.value.suggestion;
  // Kept so a reload shows it without paying again. If this fails (before the SQL runs) the suggestion is still shown.
  await a.supabase.from("review_ai_suggestions").upsert({
    study_id: studyId, reference_id: referenceId, kind: "full_text", tool: "", outcome: "", created_by: a.userId,
    payload: { ...suggestion, pdf: read.pdf, criteriaKey: criteriaKey(criteria) }, model: outcome.value.model, created_at: new Date().toISOString(),
  }, { onConflict: "study_id,reference_id,kind,tool,outcome,created_by" });
  return { ok: true, suggestion, pdf: read.pdf, credits: outcome.chargedCredits };
}
