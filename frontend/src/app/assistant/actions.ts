"use server";

import { filingsForDocuments, filingsForStudy } from "@/lib/pdf/filing";
import Anthropic from "@anthropic-ai/sdk";
import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { AiCallFailure, USER_MESSAGES, runAiOperation } from "@/lib/ai";
import { loadConfig, projectFundingTeam } from "@/lib/ai/ledger";
import { isUuid } from "@/lib/refs/validate";
import { messagesRequest, runAgent, type CreateFn } from "@/lib/assistant/agent";
import { NO_ANSWER, NO_ANSWER_SAVED, newEvidence, onlyConfirmed, reviewStrict, verifiedFromText, verifyFinalAnswer, type VerifiedAnswer } from "@/lib/assistant/answer";
import { FREE_QUESTION_LOW, FREE_QUESTION_USED } from "@/lib/assistant/free-question";
import { literatureAccess } from "@/lib/assistant/literature-access";
import { knownRefsFor, supabaseProjectData } from "@/lib/assistant/data";
import { loadAssistantLimits } from "@/lib/assistant/limits";
import { buildSystem } from "@/lib/assistant/prompts";
import { FEATURE_FOR_TIER, routeRequest } from "@/lib/assistant/router";
import { getTask, type Tier } from "@/lib/assistant/tasks";
import type { Effort } from "@/lib/ai/structured";
import type { OnStep } from "@/lib/assistant/progress";
import { STOP_NOTICE, type AssistantAnswerMessage, type AssistantMessage, type ThreadSummary } from "@/lib/assistant/types";

// The assistant request pipeline. Order matters: authenticate, validate and bound every input, check access to each
// project item through the user's own session, route to a tier, reserve credits, run the bounded agent, verify the
// answer, then store it. Everything the model returns is verified against what it actually read before the user sees it.

export type AskInput = {
  threadId?: string | null; studyId?: string | null; task: string; message: string;
  manuscriptId?: string | null; documentIds?: string[]; thorough?: boolean; idempotencyKey: string;
};
export type AskResult = { error: string } | { threadId: string; message: AssistantAnswerMessage };

/** A conversation is named by its task and project ("Review my protocol: Malaria study"), so the list reads at a glance. Without a
 * project, the start of the question follows the task. */
function threadTitle(taskLabel: string, studyTitle: string, message: string): string {
  const rest = studyTitle.trim() || message.replace(/\s+/g, " ").trim();
  return `${taskLabel}: ${rest}`.slice(0, 120);
}

/** Room for abstracts: a literature search returns far more text than a read of the project. */
const LITERATURE_LIMITS = { maxToolOutputChars: 22_000, maxTotalToolOutputChars: 56_000 };
/** How long one request may take. A literature search waits on the databases, so it gets longer (the route allows 120 seconds). */
const TIMEOUT_MS = 55_000, LITERATURE_TIMEOUT_MS = 105_000;
/** An answer is sent back to be corrected only while there is clearly time for another pass; after this it is shown as it stands. */
const REVIEW_UNTIL_MS = 60_000;

/** Effort per tier: the light tier answers short tasks, the deep tier is chosen for thorough multi-document work. */
const TIER_EFFORT: Record<Tier, Effort> = { light: "low", standard: "medium", deep: "high" };

const utcDayStart = () => { const d = new Date(); d.setUTCHours(0, 0, 0, 0); return d.toISOString(); };

/**
 * `onStep` is given only by the streaming route (app/api/assistant/route.ts), for step progress; the page's server action call
 * cannot pass a function, so there it is undefined.
 */
export async function askAssistant(input: AskInput, onStep?: OnStep): Promise<AskResult> {
  if (!process.env.ANTHROPIC_API_KEY) return { error: "The AI assistant is not configured yet (the ANTHROPIC_API_KEY environment variable is missing)." };
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return { error: USER_MESSAGES.unauthenticated };
  const admin = createAdminClient();
  let limits = await loadAssistantLimits(admin);

  // ---- Validate and bound the request ----
  const task = getTask(input.task);
  if (!task) return { error: "Choose what you want help with." };
  if (task.feature) limits = { ...limits, ...LITERATURE_LIMITS };
  const message = (input.message ?? "").replace(/\s+/g, " ").trim();
  if (message.length < 3) return { error: "Write your question first." };
  if (message.length > limits.maxMessageChars) return { error: `Your message is over ${limits.maxMessageChars} characters. Shorten it.` };
  if (!input.idempotencyKey || input.idempotencyKey.length > 100) return { error: "Invalid request." };
  const studyId = input.studyId && isUuid(input.studyId) ? input.studyId : null;
  if (input.studyId && !studyId) return { error: "Invalid project." };
  if (task.needsStudy && !studyId) return { error: "Choose the project this is about." };
  const manuscriptId = input.manuscriptId && isUuid(input.manuscriptId) ? input.manuscriptId : null;
  if (task.needsManuscript && !manuscriptId) return { error: "Choose the manuscript this is about." };
  const picked = [...new Set((input.documentIds ?? []).filter(isUuid))];
  if (picked.length > limits.maxDocuments) return { error: `Select at most ${limits.maxDocuments} PDFs.` };

  // ---- Access: everything is checked through the user's own session (row-level security) ----
  const step: OnStep = (s) => { try { onStep?.(s); } catch { /* progress must never break the request */ } };
  step({ kind: "start" });
  let studyTitle = "";
  if (studyId) {
    const { data: study } = await db.from("studies").select("title").eq("id", studyId).single();
    if (!study) return { error: "That project was not found." };
    studyTitle = study.title as string;
  }
  let manuscriptTitle = "";
  if (manuscriptId) {
    const { data: ms } = await db.from("manuscripts").select("title").eq("id", manuscriptId).eq("study_id", studyId ?? "").single();
    if (!ms) return { error: "That manuscript was not found in this project." };
    manuscriptTitle = ms.title as string;
  }
  let scope: string[] = [];
  if (picked.length) {
    const { data: docs } = await db.from("pdf_documents").select("id").eq("status", "ready").in("id", picked);
    if ((docs ?? []).length !== picked.length) return { error: "Some selected PDFs were not found or have no searchable text." };
    scope = picked;
  } else if (studyId) {
    // The PDFs filed under the project (lib/pdf/filing.ts) that have searchable text.
    const filedIds = (await filingsForStudy(db, studyId, { limit: 2000 })).map((f) => f.documentId);
    const { data: docs } = filedIds.length ? await db.from("pdf_documents").select("id").eq("status", "ready").in("id", filedIds).limit(limits.maxDocuments) : { data: [] };
    scope = (docs ?? []).map((d) => d.id as string);
  }

  // ---- Frequency and conversation limits ----
  const { count: today } = await admin.from("assistant_messages").select("id", { count: "exact", head: true }).eq("owner_id", user.id).eq("role", "assistant").gte("created_at", utcDayStart());
  if ((today ?? 0) >= limits.dailyRequestsPerUser) return { error: `You have reached today's limit of ${limits.dailyRequestsPerUser} assistant requests. It resets at midnight UTC.` };
  let threadId: string | null = null;
  let history: { role: "user" | "assistant"; content: string }[] = [];
  if (input.threadId) {
    if (!isUuid(input.threadId)) return { error: "Invalid conversation." };
    const { data: t } = await db.from("assistant_threads").select("id").eq("id", input.threadId).single();
    if (!t) return { error: "That conversation was not found." };
    const { data: msgs } = await db.from("assistant_messages").select("role, content").eq("thread_id", input.threadId).order("created_at", { ascending: false }).limit(Math.max(limits.maxMessagesPerThread, limits.historyMessages) + 1);
    if ((msgs ?? []).length >= limits.maxMessagesPerThread) return { error: "This conversation is full. Start a new one." };
    threadId = input.threadId;
    history = (msgs ?? []).slice(0, limits.historyMessages).reverse().map((m) => {
      const c = m.content as { text?: string; answer?: VerifiedAnswer };
      const text = m.role === "user" ? (c.text ?? "") : [c.answer?.summary, ...(c.answer?.blocks ?? []).map((b) => b.text)].filter(Boolean).join("\n").slice(0, 1500);
      return { role: m.role as "user" | "assistant", content: text || "(empty)" };
    });
    // The API requires the conversation to start with a user turn and alternate.
    while (history.length && history[0].role !== "user") history.shift();
    history = history.filter((h, i) => i === 0 || h.role !== history[i - 1].role);
  } else {
    const { count: threads } = await admin.from("assistant_threads").select("id", { count: "exact", head: true }).eq("owner_id", user.id);
    if ((threads ?? 0) >= limits.maxThreads) return { error: "You have the maximum number of conversations. Delete some to start a new one." };
  }

  // ---- Ask the literature: on the paid plans, and once on the Free plan. ai_reserve enforces it; here it is only explained. ----
  const access = task.feature ? await literatureAccess(admin, user.id) : null;
  if ((access?.state === "used" || access?.state === "low") && !(await projectFundingTeam(admin, user.id, studyId))) return { error: access.state === "used" ? FREE_QUESTION_USED : FREE_QUESTION_LOW };

  // ---- Route ----
  const card = [
    studyTitle ? `Project: ${studyTitle} (id ${studyId})` : "No project selected.",
    manuscriptId ? `Manuscript for this request: "${manuscriptTitle}" (id ${manuscriptId})` : "",
    scope.length ? `${scope.length} uploaded PDF(s) are in scope; use list_pdfs and search_pdfs.` : "",
  ].filter(Boolean).join("\n");
  const userText = `${card}\n\nRequest: ${message}`;
  const contextChars = userText.length + history.reduce((n, h) => n + h.content.length, 0);
  // The plan (a row in the plans table, resolved in Postgres) decides whether the deep tier is allowed.
  let deepByPlan = !limits.deepRequiresPro;
  try { const r = await admin.rpc("ai_plan_allows", { p_user: user.id, p_feature: "assistant_deep" }); if (!r.error) deepByPlan = r.data === true; } catch { /* keep the setting-based default */ }
  let route = routeRequest(
    { task: task.id, messageChars: message.length, contextChars, documentCount: scope.length + (manuscriptId ? 1 : 0), thorough: !!input.thorough, deepAllowed: deepByPlan },
    !!studyId, scope.length > 0, !!manuscriptId,
  );

  let cfg = await loadConfig(admin, route.featureKey);
  if (!cfg) return { error: USER_MESSAGES.unavailable };
  const system = buildSystem(task, route.tools);
  const perPassChars = system.length + contextChars + (route.tools.length ? limits.maxTotalToolOutputChars : 0);
  // The light tier's input cap (30,000) is no bigger than the tool-output reserve alone, so a light request that reads the
  // project can never fit. Move it up one tier rather than refusing a short question.
  if (perPassChars > cfg.feature.max_input_chars && route.tier === "light") {
    const standard = await loadConfig(admin, FEATURE_FOR_TIER.standard);
    if (standard) {
      cfg = standard;
      route = { ...route, tier: "standard", featureKey: FEATURE_FOR_TIER.standard, reasons: [...route.reasons, "Reading your project needs more room than the light tier has, so the standard tier is used."] };
    }
  }
  const reserveChars = Math.min(cfg.feature.max_input_chars, perPassChars * Math.min(cfg.feature.max_iterations, 4));
  if (perPassChars > cfg.feature.max_input_chars) return { error: USER_MESSAGES.input_too_large };

  const known = await knownRefsFor(db, studyId);
  const evidence = newEvidence();
  // Papers found in this run may be named in the text, as saved references may.
  const nameable = () => [...known, ...[...evidence.papers.values()].map((p) => ({ id: p.id, doi: p.record.doi ?? null, pmid: p.record.pmid ?? null, year: p.year, families: p.families }))];
  const client = new Anthropic();
  const create: CreateFn = async (req) => {
    const r = await client.messages.create(messagesRequest(req), { signal: req.signal });
    return { content: r.content as never, stop_reason: r.stop_reason, usage: r.usage };
  };

  const began = Date.now();
  const outcome = await runAiOperation({
    db: admin, userId: user.id, feature: route.featureKey, idempotencyKey: input.idempotencyKey, studyId,
    inputChars: reserveChars, untrustedText: message, timeoutMs: task.feature ? LITERATURE_TIMEOUT_MS : TIMEOUT_MS, maxHoldMicroUsd: access?.holdMicroUsd,
    call: async ({ model, maxOutputTokens, signal, guard }) => {
      const run = await runAgent({
        create, model, effort: TIER_EFFORT[route.tier], system, initialUser: userText, history, tools: route.tools,
        toolContext: { data: supabaseProjectData(db), studyId, documentIds: scope.length ? scope : null, manuscriptIds: manuscriptId ? [manuscriptId] : [], maxToolOutputChars: limits.maxToolOutputChars, maxDocumentChars: limits.maxDocumentChars, evidence },
        guard, signal, onStep: step, ...(task.strict ? { review: (a) => (Date.now() - began < (task.feature ? REVIEW_UNTIL_MS : REVIEW_UNTIL_MS / 2) ? reviewStrict(a, evidence, nameable()) : null) } : {}), maxIterations: cfg.feature.max_iterations, maxOutputTokens, inputBudgetChars: perPassChars, maxTotalToolOutputChars: limits.maxTotalToolOutputChars,
      });
      // A refusal is reported as such (its real usage is recorded), never shown as a half answer.
      if (run.stop === "refused" && !run.answer) throw new AiCallFailure("model refused", "refused", run.usage);
      step({ kind: "checking" });
      const notice = STOP_NOTICE[run.stop];
      const names = nameable();
      const checked: VerifiedAnswer = run.answer
        ? verifyFinalAnswer(run.answer, evidence, names)
        : verifiedFromText(task.strict ? "" : run.looseText, names, notice ?? "The assistant did not produce an answer.");
      const answer = task.strict && run.answer ? onlyConfirmed(checked, evidence, task.feature ? NO_ANSWER : NO_ANSWER_SAVED) : checked;
      if (run.answer && notice) answer.caveats.unshift(notice);
      return { value: { answer, run }, usage: run.usage };
    },
  });
  if (!outcome.ok) return { error: outcome.message };

  // ---- Store ----
  step({ kind: "saving" });
  const now = new Date().toISOString();
  const { answer, run } = outcome.value;
  const out: AssistantAnswerMessage = {
    id: null, role: "assistant", task: task.id, answer, stop: run.stop, tier: route.tier, model: outcome.model, routeReasons: route.reasons,
    downgraded: route.downgraded, iterations: run.iterations, toolCalls: run.toolCalls, chargedCredits: outcome.chargedCredits, createdAt: now,
  };
  try {
    if (!threadId) {
      const { data: t, error } = await admin.from("assistant_threads").insert({ owner_id: user.id, study_id: studyId, title: threadTitle(task.label, studyTitle, message) }).select("id").single();
      if (error || !t) throw new Error("thread");
      threadId = t.id as string;
    }
    await admin.from("assistant_messages").insert({ thread_id: threadId, owner_id: user.id, role: "user", task: task.id, content: { text: message }, created_at: new Date(Date.now() - 1000).toISOString() });
    const { data: saved } = await admin.from("assistant_messages").insert({
      thread_id: threadId, owner_id: user.id, role: "assistant", task: task.id, model: outcome.model, tier: route.tier, charged_credits: outcome.chargedCredits,
      content: { answer, stop: run.stop, routeReasons: route.reasons, downgraded: route.downgraded, iterations: run.iterations, toolCalls: run.toolCalls },
    }).select("id").single();
    out.id = (saved?.id as string | undefined) ?? null;
    await admin.from("assistant_threads").update({ updated_at: now }).eq("id", threadId);
  } catch {
    // The answer is still shown; it just was not saved to the history.
  }
  revalidatePath("/assistant");
  return { threadId: threadId ?? "", message: out };
}

export async function listThreads(): Promise<ThreadSummary[]> {
  const db = await createClient();
  const { data } = await db.from("assistant_threads").select("id, title, study_id, updated_at").order("updated_at", { ascending: false }).limit(50);
  return (data ?? []).map((t) => ({ id: t.id as string, title: t.title as string, studyId: (t.study_id as string | null) ?? null, updatedAt: t.updated_at as string }));
}

export async function getThread(id: string): Promise<{ messages: AssistantMessage[] } | { error: string }> {
  if (!isUuid(id)) return { error: "Invalid conversation." };
  const db = await createClient();
  const { data, error } = await db.from("assistant_messages").select("id, role, task, content, model, tier, charged_credits, created_at").eq("thread_id", id).order("created_at");
  if (error) return { error: "Could not load the conversation." };
  const messages: AssistantMessage[] = (data ?? []).map((m) => {
    const c = m.content as Record<string, unknown>;
    if (m.role === "user") return { id: m.id as string, role: "user", task: (m.task as string) ?? "", text: String(c.text ?? ""), createdAt: m.created_at as string };
    return {
      id: m.id as string, role: "assistant", task: (m.task as string) ?? "", answer: c.answer as VerifiedAnswer, stop: (c.stop as AssistantAnswerMessage["stop"]) ?? "answered",
      tier: (m.tier as AssistantAnswerMessage["tier"]) ?? "standard", model: (m.model as string) ?? "", routeReasons: (c.routeReasons as string[]) ?? [], downgraded: !!c.downgraded,
      iterations: Number(c.iterations ?? 0), toolCalls: Number(c.toolCalls ?? 0), chargedCredits: Number(m.charged_credits ?? 0), createdAt: m.created_at as string,
    };
  });
  return { messages };
}

export async function deleteThread(id: string): Promise<{ error?: string }> {
  if (!isUuid(id)) return { error: "Invalid conversation." };
  const db = await createClient();
  const { error } = await db.from("assistant_threads").delete().eq("id", id);
  if (error) return { error: "Could not delete the conversation." };
  revalidatePath("/assistant");
  return {};
}

export type ProjectOptions = { studies: { id: string; title: string }[]; manuscripts: { id: string; study_id: string; title: string }[]; pdfs: { id: string; title: string; study_ids: string[] }[] };

export async function loadProjectOptions(): Promise<ProjectOptions> {
  const db = await createClient();
  const [{ data: studies }, { data: manuscripts }, { data: pdfs }] = await Promise.all([
    db.from("studies").select("id, title").order("title"),
    db.from("manuscripts").select("id, study_id, title").order("updated_at", { ascending: false }).limit(100),
    db.from("pdf_documents").select("id, title").eq("status", "ready").order("created_at", { ascending: false }).limit(100),
  ]);
  // The projects each PDF is filed under (lib/pdf/filing.ts).
  const filed = await filingsForDocuments(db, (pdfs ?? []).map((p) => p.id as string));
  const pdfOptions = (pdfs ?? []).map((p) => ({ id: p.id as string, title: p.title as string, study_ids: (filed.get(p.id as string) ?? []).map((f) => f.studyId) }));
  return { studies: (studies ?? []) as ProjectOptions["studies"], manuscripts: (manuscripts ?? []) as ProjectOptions["manuscripts"], pdfs: pdfOptions };
}
