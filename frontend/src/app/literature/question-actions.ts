"use server";

import Anthropic from "@anthropic-ai/sdk";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { USER_MESSAGES, UNTRUSTED_SYSTEM_NOTICE, runAiOperation } from "@/lib/ai";
import { callStructured } from "@/lib/ai/structured";
import { loadConfig } from "@/lib/ai/ledger";
import { routeCandidates } from "@/lib/ai/route";
import { creditsFor } from "@/lib/ai/cost-confirm";
import { wrapUntrusted } from "@/lib/ai/untrusted";
import {
  QUESTION_MAX, QUESTION_QUERY_SYSTEM, QuestionQuerySchema, assemble, checkMesh, questionQueryUser, recheck, type BuiltQuery,
} from "@/lib/literature/question-query";

// Plain-question search in the Literature Explorer: one metered AI call drafts the concepts, then every MeSH heading is checked
// against NLM's MeSH vocabulary (free, no credits) and the PubMed query is assembled in code from what was found.

const FEATURE = "lit_query_builder";
const SYSTEM = QUESTION_QUERY_SYSTEM + UNTRUSTED_SYSTEM_NOTICE;

async function signedIn() {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  return user?.id ?? null;
}

/** The most credits a question can cost (the reservation's worst case), shown before the person runs it. Null when unknown. */
export async function questionQueryCost(): Promise<{ credits: number | null }> {
  try {
    const cfg = await loadConfig(createAdminClient(), FEATURE);
    if (!cfg || !cfg.feature.enabled) return { credits: null };
    const best = routeCandidates(cfg, SYSTEM.length + QUESTION_MAX + 200)[0];
    return { credits: best ? creditsFor(best.worstCaseMicroUsd, cfg.credit_value_micro_usd) : null };
  } catch {
    return { credits: null };
  }
}

export type QuestionQueryResponse = { error: string } | { built: BuiltQuery; credits: number };

export async function buildQueryFromQuestion(question: string, idempotencyKey: string): Promise<QuestionQueryResponse> {
  const userId = await signedIn();
  if (!userId) return { error: USER_MESSAGES.unauthenticated };
  if (!process.env.ANTHROPIC_API_KEY) return { error: USER_MESSAGES.unavailable };
  const q = String(question ?? "").replace(/\s+/g, " ").trim();
  if (q.length < 10 || q.length > QUESTION_MAX) return { error: `Write your question in 10 to ${QUESTION_MAX} characters.` };
  if (!idempotencyKey || idempotencyKey.length > 100) return { error: "Invalid request." };

  const user = questionQueryUser(q, wrapUntrusted);
  const client = new Anthropic();
  const outcome = await runAiOperation({
    db: createAdminClient(), userId, feature: FEATURE, idempotencyKey,
    inputChars: SYSTEM.length + user.length, untrustedText: q,
    call: async ({ model, maxOutputTokens, signal }) => {
      const r = await callStructured(client, { model, maxTokens: maxOutputTokens, system: SYSTEM, user, schema: QuestionQuerySchema, effort: "medium", signal, cacheSystem: true });
      return { value: r.value, usage: r.usage };
    },
  });
  if (!outcome.ok) return { error: outcome.message };
  const out = outcome.value;
  const checks = await checkMesh(out.concepts.flatMap((c) => c.mesh));
  const built = assemble(q, out, checks);
  if (!built.concepts.length || !built.pubmed) return { error: "No search concepts could be found in that question. Name the people or condition and what you want to know about them, then try again." };
  return { built, credits: outcome.chargedCredits };
}

/** Checks the headings again when MeSH could not be reached the first time. No AI, no credits. */
export async function recheckQuestionMesh(built: BuiltQuery): Promise<{ error: string } | { built: BuiltQuery }> {
  if (!(await signedIn())) return { error: USER_MESSAGES.unauthenticated };
  if (!built || !Array.isArray(built.concepts)) return { error: "Invalid request." };
  const terms = built.concepts.flatMap((c) => (Array.isArray(c.mesh) ? c.mesh : [])).filter((m) => m && m.status !== "found").map((m) => String(m.term ?? ""));
  if (!terms.length) return { built };
  return { built: recheck(built, await checkMesh(terms)) };
}
