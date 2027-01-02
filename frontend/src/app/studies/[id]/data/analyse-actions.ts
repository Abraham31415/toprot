"use server";

import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";
import { UNTRUSTED_SYSTEM_NOTICE, runAiOperation, wrapUntrusted } from "@/lib/ai";
import { callStructured } from "@/lib/ai/structured";
import { loadLog } from "@/lib/datastudio/log-server";
import { AnalysePlanSchema, readAnalysePlan, type AnalysePlan, type FigureProposal, type Proposal } from "@/lib/datastudio/analyse/plan";
import { ANALYSE_SYSTEM, FOLLOW_UP_RULES, MAX_AIM, MAX_EXTRA, MAX_QUESTION, analyseText, planText, type AnalyseContext, type PlanLine } from "@/lib/datastudio/analyse/send";
import { methodIdOf } from "@/lib/datastudio/planned";
import { getVersion, loadVersionData, projectLimits } from "@/lib/datastudio/server";
import { DataError, type Dataset } from "@/lib/datastudio/types";
import { cleanAnalysisPlan, objectiveOptions, type LinkableObjective } from "@/lib/protocol/objective-links";
import { objectiveLabels } from "@/lib/protocol/options";
import { createAdminClient } from "@/lib/supabase/admin";

// "Analyse with AI" in Data Studio (lib/datastudio/analyse). The saved version is loaded here and never taken from the browser, and what
// goes to the model is written by analyseText: the objectives, planned analyses and protocol variables, and the columns' names, labels,
// types, ranges and counts, never a row or a category's answers. Each proposal is checked against the data with the same rules every
// run uses. Nothing is run or written here: the person ticks the proposals and runs them as ordinary analyses.
// Metered as "data_analyse", which only the paid plans have; the credit ledger enforces it.

export type AnalyseResponse = { ok: true; plan: AnalysePlan; sent: string; private: number; more: number; credits: number } | { ok: false; error: string };

const Input = z.object({ aim: z.string().trim().max(MAX_AIM).optional(), outcome: z.string().max(200).optional(), extra: z.string().trim().max(MAX_EXTRA).optional() });

type Supa = Extract<Awaited<ReturnType<typeof requireProject>>, { ok: true }>["supabase"];
/** The current protocol's objectives, planned analyses and variables, with this dataset's links, read the way the Data Studio page reads them. */
async function contextOf(db: Supa, studyId: string, datasetId: string, columns: string[]): Promise<AnalyseContext> {
  const empty: AnalyseContext = { objectives: [], planned: [], vars: [], links: [] };
  try {
    const { data: protocol } = await db.from("protocol_versions").select("id, study_design, research_question, analysis_plan").eq("study_id", studyId).in("status", ["draft", "registered"]).order("version_number", { ascending: false }).limit(1).maybeSingle();
    const [{ data: objectiveRows }, { data: variableRows }, { data: mappingRows }] = await Promise.all([
      protocol ? db.from("protocol_objectives").select("*").eq("protocol_version_id", protocol.id).order("display_order") : Promise.resolve({ data: [] }),
      protocol ? db.from("protocol_variables").select("variable_slug, variable_name, variable_type, role, unit, description").eq("protocol_version_id", protocol.id).order("display_order") : Promise.resolve({ data: [] }),
      db.from("ds_variable_mappings").select("variable_slug, column_name").eq("study_id", studyId).eq("dataset_id", datasetId),
    ]);
    type VarRow = { variable_slug: string; variable_name: string; variable_type: string; role: string; unit: string | null; description: string | null };
    const vars = ((variableRows ?? []) as VarRow[]).map((v) => ({ slug: v.variable_slug, name: v.variable_name, type: v.variable_type, role: v.role, unit: v.unit, description: v.description }));
    const links = ((mappingRows ?? []) as { variable_slug: string; column_name: string }[]).map((m) => ({ slug: m.variable_slug, column: m.column_name }));
    const cols = new Set(columns), colOf = (slug: string) => { if (!slug) return null; const l = links.find((x) => x.slug === slug && cols.has(x.column)); return l ? l.column : cols.has(slug) ? slug : null; };
    const p = protocol as { study_design?: string | null; research_question?: string | null; analysis_plan?: unknown } | null;
    const objectives = objectiveOptions((objectiveRows ?? []) as LinkableObjective[], objectiveLabels(p?.study_design ?? "")).map((o) => ({ ref: o.ref, label: o.short, description: o.description }));
    const planned = cleanAnalysisPlan(p?.analysis_plan).map((r) => ({ objectiveRef: r.objective_ref, method: methodIdOf(r) ?? r.method, outcome: colOf(r.outcome), exposure: colOf(r.exposure) }));
    return { design: p?.study_design ?? null, question: p?.research_question ?? null, objectives, planned, vars, links };
  } catch { return empty; }
}

export async function analyseWithAi(studyId: string, datasetId: string, versionId: string, input: z.input<typeof Input>, idempotencyKey: string): Promise<AnalyseResponse> {
  const q = Input.safeParse(input);
  if (!isUuid(studyId) || !isUuid(datasetId) || !isUuid(versionId) || !q.success || typeof idempotencyKey !== "string" || idempotencyKey.length < 8 || idempotencyKey.length > 100) return { ok: false, error: "Invalid request." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false, error: "AI help is not configured yet (the ANTHROPIC_API_KEY environment variable is missing)." };

  let data: Dataset;
  try { data = await loadVersionData(await getVersion(studyId, datasetId, versionId)); } catch (e) { return { ok: false, error: e instanceof DataError ? e.message : "The dataset could not be read." }; }
  const [ctx, limits] = await Promise.all([contextOf(a.supabase, studyId, datasetId, data.variables.map((v) => v.name)), projectLimits(studyId)]);
  if (!ctx.objectives.length && !q.data.aim) return { ok: false, error: "Write your aim in one sentence first." };
  const sent = analyseText(data, ctx, q.data);
  if (!sent.columns.length) return { ok: false, error: "No column here can be used. Columns that look private, such as IDs, names and free text, are never sent to AI." };
  const system = ANALYSE_SYSTEM + UNTRUSTED_SYSTEM_NOTICE;
  const log = await loadLog(studyId, datasetId).then((l) => l.text).catch(() => "");
  const user = `Plan the analysis of this dataset.\n\nDATA AND STUDY:\n${wrapUntrusted(sent.text)}${log ? `\n\nANALYSIS LOG (what was already done to this dataset and why, oldest first):\n${wrapUntrusted(log)}` : ""}`;
  const client = new Anthropic();
  const outcome = await runAiOperation({
    db: createAdminClient(), userId: a.userId, feature: "data_analyse", idempotencyKey, studyId, inputChars: system.length + user.length, untrustedText: `${sent.text}\n${log}`, timeoutMs: 55_000,
    call: async ({ model, maxOutputTokens, signal }) => {
      const r = await callStructured(client, { model, maxTokens: maxOutputTokens, system, user, schema: AnalysePlanSchema, effort: "medium", signal });
      return { value: readAnalysePlan(r.value, data, { tier: limits.method_tier, objectives: ctx.objectives.map((o) => o.ref) }), usage: r.usage };
    },
  });
  if (!outcome.ok) return { ok: false, error: outcome.message };
  return { ok: true, plan: outcome.value, sent: user, private: sent.private, more: sent.more, credits: outcome.chargedCredits };
}

export type PlanAnswer = { ok: true; answer: string; changes: Proposal[]; figures: FigureProposal[]; left: string[]; sent: string; credits: number } | { ok: false; error: string };
const Ask = z.object({
  question: z.string().trim().min(2).max(MAX_QUESTION),
  plan: z.array(z.object({ objective: z.string().max(300), method: z.string().max(80), summary: z.string().max(600), reason: z.string().max(400) })).max(30),
  turns: z.array(z.object({ q: z.string().max(MAX_QUESTION), a: z.string().max(2000) })).max(4),
  aim: z.string().trim().max(MAX_AIM).optional(),
});

/**
 * A follow-up question about the plan on screen ("why asthma severity and not smoking?", "add smoking status"). AI answers from the
 * protocol, the columns and the analysis log, and a change it proposes comes back as plan items checked like any other proposal, for
 * the person to add or leave. Nothing runs here. The plan lines and earlier turns come from the browser and are sent as untrusted text.
 */
export async function askAboutPlan(studyId: string, datasetId: string, versionId: string, input: z.input<typeof Ask>, idempotencyKey: string): Promise<PlanAnswer> {
  const q = Ask.safeParse(input);
  if (!isUuid(studyId) || !isUuid(datasetId) || !isUuid(versionId) || !q.success || typeof idempotencyKey !== "string" || idempotencyKey.length < 8 || idempotencyKey.length > 100) return { ok: false, error: "Invalid request." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false, error: "AI help is not configured yet (the ANTHROPIC_API_KEY environment variable is missing)." };
  let data: Dataset;
  try { data = await loadVersionData(await getVersion(studyId, datasetId, versionId)); } catch (e) { return { ok: false, error: e instanceof DataError ? e.message : "The dataset could not be read." }; }
  const [ctx, limits] = await Promise.all([contextOf(a.supabase, studyId, datasetId, data.variables.map((v) => v.name)), projectLimits(studyId)]);
  const sent = analyseText(data, ctx, { aim: q.data.aim });
  const log = await loadLog(studyId, datasetId).then((l) => l.text).catch(() => "");
  const plan = planText(q.data.plan as PlanLine[]);
  const earlier = q.data.turns.map((t) => `RESEARCHER: ${t.q}\nYOU: ${t.a}`).join("\n\n");
  const system = `${ANALYSE_SYSTEM}\n\n${FOLLOW_UP_RULES}${UNTRUSTED_SYSTEM_NOTICE}`;
  const user = `DATA AND STUDY:\n${wrapUntrusted(sent.text)}${log ? `\n\nANALYSIS LOG (what was already done to this dataset and why, oldest first):\n${wrapUntrusted(log)}` : ""}\n\nCURRENT PLAN (as on the researcher's screen):\n${wrapUntrusted(plan)}${earlier ? `\n\nCONVERSATION SO FAR:\n${wrapUntrusted(earlier)}` : ""}\n\nQUESTION: ${wrapUntrusted(q.data.question)}`;
  const client = new Anthropic();
  const outcome = await runAiOperation({
    db: createAdminClient(), userId: a.userId, feature: "data_analyse", idempotencyKey, studyId, inputChars: system.length + user.length, untrustedText: `${sent.text}\n${log}\n${plan}\n${earlier}\n${q.data.question}`, timeoutMs: 55_000,
    call: async ({ model, maxOutputTokens, signal }) => {
      const r = await callStructured(client, { model, maxTokens: maxOutputTokens, system, user, schema: AnalysePlanSchema, effort: "medium", signal });
      return { value: readAnalysePlan(r.value, data, { tier: limits.method_tier, objectives: ctx.objectives.map((o) => o.ref) }), usage: r.usage };
    },
  });
  if (!outcome.ok) return { ok: false, error: outcome.message };
  return { ok: true, answer: outcome.value.message, changes: outcome.value.proposals, figures: outcome.value.figures, left: outcome.value.left, sent: user, credits: outcome.chargedCredits };
}
