"use server";

import Anthropic from "@anthropic-ai/sdk";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";
import { UNTRUSTED_SYSTEM_NOTICE, runAiOperation } from "@/lib/ai";
import { callStructured } from "@/lib/ai/structured";
import { buildSuggestUser, criteriaKey, reviewCriteria, SUGGEST_BATCH, SUGGEST_SYSTEM, SuggestSchema, verifySuggestions, type ScreenRecord, type Suggestion } from "@/lib/review/suggest";

// Screening helper. Suggests include, exclude or unsure for up to SUGGEST_BATCH records at title and abstract, checked against the
// review's own criteria (lib/review/suggest.ts). It never records a decision: suggestions are stored for the page to show, and the
// researcher accepts one with the normal screening action. Metered as "screening_suggest" (Claude Haiku 5.5).

export type SuggestResponse = { ok: true; suggestions: Suggestion[]; criteriaKey: string; credits: number } | { ok: false; error: string };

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
    .map((r, i) => ({ n: i + 1, referenceId: r!.id as string, title: String(r!.title).trim(), abstract: String(r!.abstract ?? "") }));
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
  if (!outcome.ok) return { ok: false, error: outcome.message };

  // Kept so a reload shows them without paying again. If this fails the suggestions are still shown on the page.
  const key = criteriaKey(criteria);
  const rows = outcome.value.suggestions.map((s) => ({
    study_id: studyId, reference_id: s.referenceId, suggestion: s.suggestion, reason: s.reason, criteria: s.criteria, quote: s.quote,
    downgraded_from: s.downgradedFrom ?? null, criteria_key: key, model: outcome.value.model, created_by: a.userId, created_at: new Date().toISOString(),
  }));
  if (rows.length) await a.supabase.from("reference_screening_suggestions").upsert(rows, { onConflict: "study_id,reference_id" });
  return { ok: true, suggestions: outcome.value.suggestions, criteriaKey: key, credits: outcome.chargedCredits };
}
