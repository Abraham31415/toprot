"use server";

import Anthropic from "@anthropic-ai/sdk";
import { revalidatePath } from "next/cache";
import { UNTRUSTED_SYSTEM_NOTICE, runAiOperation, wrapUntrusted } from "@/lib/ai";
import { callStructured } from "@/lib/ai/structured";
import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { MAX_QUESTION, PICK_SYSTEM, PickSchema, catalogueText, readPick, type ToolPick } from "@/lib/tools/ai/pick";
import {
  EXPLAIN_SYSTEM, ExplainSchema, JUSTIFY_SYSTEM, canExplain, canJustify, namesOtherSource, paragraphForProtocol, readExplain, sourceText,
  type ExplainKind, type ExplainResult,
} from "@/lib/tools/ai/explain";
import { untracedNumbers } from "@/lib/datastudio/ai";
import { recompute } from "@/lib/tools/recompute";
import { GUIDE_PICK_SYSTEM, GuidePickSchema, guideCatalogue, readGuidePick, type GuidePick } from "@/lib/resources/guide-pick";
import { publishedArticles } from "@/lib/resources/articles";

// AI on the public Research Toolkit (/tools). The calculators stay open to everyone and never use AI; these two helps need a free
// account and go through the shared AI credit ledger like every other AI feature ("toolkit_pick" and "toolkit_explain", migration
// 20270404090000_toolkit_ai.sql). Free accounts may use them a few times a day (the ledger enforces it; toolkitAllowance reads it
// first so the message is clear). AI never computes a number: it picks a calculator and fills inputs the person stated, or writes
// about a result that the server computed again from the inputs.

export type PickResponse = { ok: true; pick: ToolPick; credits: number } | { ok: false; error: string; signIn?: boolean };
export type GuidePickResponse = { ok: true; pick: GuidePick; credits: number } | { ok: false; error: string; signIn?: boolean };
export type ExplainResponse = { ok: true; result: ExplainResult; credits: number } | { ok: false; error: string; signIn?: boolean };

const SIGN_IN = "Sign in to use AI on the Research Toolkit. A ToProt account is free.";
const okKey = (k: unknown): k is string => typeof k === "string" && k.length >= 8 && k.length <= 100;

/** The daily limit for free accounts, read before any credit is held. Null when there is no limit or it cannot be read (the ledger still enforces it). */
async function overDailyLimit(userId: string): Promise<string | null> {
  try {
    const { data, error } = await createAdminClient().rpc("toolkit_ai_allowance", { p_user: userId });
    if (error || !data) return null;
    const a = data as { limited?: boolean; used?: number; daily?: number };
    if (a.limited && Number(a.used) >= Number(a.daily)) {
      return `You have used today's ${a.daily} AI helps on the Research Toolkit. They reset at midnight UTC, and the calculators themselves work without AI.`;
    }
  } catch { /* the ledger still checks */ }
  return null;
}

export async function pickToolWithAi(question: string, idempotencyKey: string): Promise<PickResponse> {
  const q = typeof question === "string" ? question.replace(/\s+/g, " ").trim() : "";
  if (q.length < 3 || q.length > MAX_QUESTION || !okKey(idempotencyKey)) return { ok: false, error: `Describe your study question in up to ${MAX_QUESTION} characters.` };
  const profile = await getCurrentProfile();
  if (!profile) return { ok: false, error: SIGN_IN, signIn: true };
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false, error: "AI help is not configured yet." };
  const limit = await overDailyLimit(profile.id);
  if (limit) return { ok: false, error: limit };

  // The tool list is fixed text and goes first, so it is cached between requests; the description is the only varying part.
  const system = PICK_SYSTEM + catalogueText() + "\n" + UNTRUSTED_SYSTEM_NOTICE;
  const user = `Which tool fits this study question?\n\n${wrapUntrusted(q)}`;
  const client = new Anthropic();
  const outcome = await runAiOperation({
    db: createAdminClient(), userId: profile.id, feature: "toolkit_pick", idempotencyKey, inputChars: system.length + user.length, untrustedText: q, timeoutMs: 45_000,
    call: async ({ model, maxOutputTokens, signal }) => {
      const r = await callStructured(client, { model, maxTokens: maxOutputTokens, system, user, schema: PickSchema, effort: "low", signal, cacheSystem: true });
      return { value: readPick(r.value), usage: r.usage };
    },
  });
  if (!outcome.ok) return { ok: false, error: outcome.message };
  return { ok: true, pick: outcome.value, credits: outcome.chargedCredits };
}

/**
 * "Ask AI which guide fits" on the Resources page: one published guide and the tool that puts it into practice. Metered as the toolkit's
 * pick (toolkit_pick), so it shares the toolkit's daily allowance and needs no feature of its own.
 */
export async function pickGuideWithAi(question: string, idempotencyKey: string): Promise<GuidePickResponse> {
  const q = typeof question === "string" ? question.replace(/\s+/g, " ").trim() : "";
  if (q.length < 3 || q.length > MAX_QUESTION || !okKey(idempotencyKey)) return { ok: false, error: `Describe your study question in up to ${MAX_QUESTION} characters.` };
  const profile = await getCurrentProfile();
  if (!profile) return { ok: false, error: SIGN_IN, signIn: true };
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false, error: "AI help is not configured yet." };
  const limit = await overDailyLimit(profile.id);
  if (limit) return { ok: false, error: limit };

  const guides = publishedArticles().map((a) => ({ slug: a.slug, title: a.title, summary: a.summary, tools: a.tools }));
  const system = GUIDE_PICK_SYSTEM + guideCatalogue(guides) + "\n" + UNTRUSTED_SYSTEM_NOTICE;
  const user = `Which guide and tool fit this study question?\n\n${wrapUntrusted(q)}`;
  const client = new Anthropic();
  const outcome = await runAiOperation({
    db: createAdminClient(), userId: profile.id, feature: "toolkit_pick", idempotencyKey, inputChars: system.length + user.length, untrustedText: q, timeoutMs: 45_000,
    call: async ({ model, maxOutputTokens, signal }) => {
      const r = await callStructured(client, { model, maxTokens: maxOutputTokens, system, user, schema: GuidePickSchema, effort: "low", signal, cacheSystem: true });
      return { value: readGuidePick(r.value, guides), usage: r.usage };
    },
  });
  if (!outcome.ok) return { ok: false, error: outcome.message };
  return { ok: true, pick: outcome.value, credits: outcome.chargedCredits };
}

export async function explainResultWithAi(slug: string, raw: Record<string, string>, kind: ExplainKind, idempotencyKey: string): Promise<ExplainResponse> {
  if ((kind !== "explain" && kind !== "justify") || !okKey(idempotencyKey) || !raw || typeof raw !== "object") return { ok: false, error: "Invalid request." };
  const profile = await getCurrentProfile();
  if (!profile) return { ok: false, error: SIGN_IN, signIn: true };
  const r = recompute(slug, raw);
  if ("error" in r) return { ok: false, error: r.error };
  if (!canExplain(r.calc) || (kind === "justify" && !canJustify(r.calc))) return { ok: false, error: "AI cannot write about this tool's result." };
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false, error: "AI help is not configured yet." };
  const limit = await overDailyLimit(profile.id);
  if (limit) return { ok: false, error: limit };

  const source = sourceText(r.calc, raw, r.result);
  const system = (kind === "justify" ? JUSTIFY_SYSTEM : EXPLAIN_SYSTEM) + "\n" + UNTRUSTED_SYSTEM_NOTICE;
  const user = `${kind === "justify" ? "Write the sample size justification paragraph" : "Explain this result"}.\n\n${wrapUntrusted(source)}`;
  const client = new Anthropic();
  const outcome = await runAiOperation({
    db: createAdminClient(), userId: profile.id, feature: "toolkit_explain", idempotencyKey, inputChars: system.length + user.length, untrustedText: source, timeoutMs: 45_000,
    call: async ({ model, maxOutputTokens, signal }) => {
      const res = await callStructured(client, { model, maxTokens: maxOutputTokens, system, user, schema: ExplainSchema, effort: "low", signal });
      return { value: readExplain(res.value, r.calc, source, kind), usage: res.usage };
    },
  });
  if (!outcome.ok) return { ok: false, error: outcome.message };
  return { ok: true, result: outcome.value, credits: outcome.chargedCredits };
}

/**
 * Add an AI justification paragraph to the draft protocol's Statistics section. The result is computed again from the inputs and
 * every number in the paragraph must be in it; the formula source is taken from the calculator's own references. Appends only.
 */
export async function addJustificationToProtocol(studyId: string, slug: string, raw: Record<string, string>, text: string, cites: string[]): Promise<{ error?: string; message?: string; href?: string }> {
  if (!isUuid(studyId) || typeof text !== "string" || !text.trim() || text.length > 3000 || !Array.isArray(cites)) return { error: "Invalid request." };
  const profile = await getCurrentProfile();
  if (!profile) return { error: "Sign in to add to a protocol." };
  const access = await requireProject(studyId, "write");
  if (!access.ok) return { error: access.error };
  const r = recompute(slug, raw);
  if ("error" in r) return { error: r.error };
  if (!canJustify(r.calc)) return { error: "Only a sample size paragraph can be added here." };
  const source = sourceText(r.calc, raw, r.result);
  const untraced = untracedNumbers(text, source);
  if (untraced.length) return { error: `Some numbers are not in the calculator's result (${untraced.join(", ")}). Correct them or run the calculator again first.` };
  if (namesOtherSource(text, source)) return { error: "The paragraph names a source that is not in the calculator's references. Remove it first." };
  const refs = cites.filter((c) => r.calc.references.includes(c)).slice(0, 2);
  const paragraph = paragraphForProtocol(text, refs);

  const supabase = await createClient();
  const { data: version } = await supabase.from("protocol_versions").select("id, statistical_methods").eq("study_id", studyId).eq("status", "draft")
    .order("version_number", { ascending: false }).limit(1).single();
  if (!version) return { error: "This project has no draft protocol to edit. Locked protocols cannot be changed." };
  const existing = String((version as { statistical_methods: string | null }).statistical_methods ?? "").trim();
  if (existing.includes(text.trim())) return { message: "That paragraph is already in the protocol.", href: `/studies/${studyId}/protocol?step=statistics` };
  const { error } = await supabase.from("protocol_versions").update({ statistical_methods: existing ? `${existing}\n\n${paragraph}` : paragraph }).eq("id", version.id);
  if (error) return { error: error.message };
  revalidatePath(`/studies/${studyId}/protocol`);
  return { message: "Added to the Statistics section of your protocol.", href: `/studies/${studyId}/protocol?step=statistics` };
}
