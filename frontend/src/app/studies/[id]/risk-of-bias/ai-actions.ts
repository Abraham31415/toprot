"use server";

import Anthropic from "@anthropic-ai/sdk";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";
import { UNTRUSTED_SYSTEM_NOTICE, runAiOperation } from "@/lib/ai";
import { callStructured } from "@/lib/ai/structured";
import { shortCitation } from "@/lib/literature/convert";
import { rowToRef, type RefRow } from "@/lib/refs/convert";
import { pdfPassagesFor, type StudyPdf } from "@/lib/review/pdf-passages";
import { toolById } from "@/lib/review/rob";
import { buildRobUser, robQueries, robQuestions, robSchema, robSystem, verifyRob, type RobModelOutput, type RobSuggestion } from "@/lib/review/rob-suggest";

// "Suggest from the PDF" on a risk-of-bias assessment. Reads the study's own PDF (row-level security decides which PDFs the caller may
// read) and returns a checked answer for each domain, item or question of the tool (lib/review/rob-suggest.ts). Nothing is saved as a
// judgement here: the assessor uses each answer and saves the form. The suggestions are kept for the person who asked. Metered as
// "rob_suggest" (Claude Opus 5.5, 20270323090000_review_ai_fulltext_rob.sql).

export type RobSuggestResponse = { ok: true; suggestions: RobSuggestion[]; pdf: StudyPdf; credits: number } | { ok: false; error: string };

export async function suggestRiskOfBias(studyId: string, referenceId: string, toolId: string, outcome: string, idempotencyKey: string): Promise<RobSuggestResponse> {
  const tool = toolById(String(toolId ?? ""));
  const result = String(outcome ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  if (!isUuid(studyId) || !isUuid(referenceId) || !tool || typeof idempotencyKey !== "string" || idempotencyKey.length < 8 || idempotencyKey.length > 100) return { ok: false, error: "Invalid request." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false, error: "AI help is not configured yet (the ANTHROPIC_API_KEY environment variable is missing)." };
  const [{ data: incl }, { data: refRow }] = await Promise.all([
    a.supabase.from("reference_screening").select("full_text").eq("study_id", studyId).eq("reference_id", referenceId).maybeSingle(),
    a.supabase.from("study_references").select("*").eq("id", referenceId).eq("study_id", studyId).maybeSingle(),
  ]);
  if (incl?.full_text !== "include") return { ok: false, error: "Only studies included at full text can be assessed." };
  if (!refRow) return { ok: false, error: "That reference is no longer in this project." };
  const questions = robQuestions(tool);
  const read = await pdfPassagesFor(a.supabase, referenceId, robQueries(questions));
  if (!read.ok) return read;

  const r = rowToRef(refRow as RefRow & { id: string });
  const system = robSystem(tool) + UNTRUSTED_SYSTEM_NOTICE;
  const user = buildRobUser(questions, { label: shortCitation(r.authors, r.year), title: r.title, outcome: result }, read.passages);
  const schema = robSchema(questions);
  const client = new Anthropic();
  const op = await runAiOperation({
    db: createAdminClient(), userId: a.userId, feature: "rob_suggest", idempotencyKey, studyId,
    inputChars: system.length + user.length, untrustedText: read.passages.map((p) => p.text).join("\n"),
    call: async ({ model, maxOutputTokens, signal }) => {
      const res = await callStructured(client, { model, maxTokens: maxOutputTokens, system, user, schema, effort: "high", signal });
      return { value: { suggestions: verifyRob(res.value as RobModelOutput, questions, read.passages), model }, usage: res.usage };
    },
  });
  if (!op.ok) return { ok: false, error: op.message };
  const suggestions = op.value.suggestions;
  await a.supabase.from("review_ai_suggestions").upsert({
    study_id: studyId, reference_id: referenceId, kind: "rob", tool: tool.id, outcome: tool.perOutcome ? result : "", created_by: a.userId,
    payload: { suggestions, pdf: read.pdf }, model: op.value.model, created_at: new Date().toISOString(),
  }, { onConflict: "study_id,reference_id,kind,tool,outcome,created_by" });
  return { ok: true, suggestions, pdf: read.pdf, credits: op.chargedCredits };
}
