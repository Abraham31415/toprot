"use server";

import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";
import { UNTRUSTED_SYSTEM_NOTICE, runAiOperation, wrapUntrusted } from "@/lib/ai";
import { callStructured } from "@/lib/ai/structured";
import { loadLog } from "@/lib/datastudio/log-server";
import { cleanRules } from "@/lib/datastudio/checks";
import { PREPARE_SYSTEM, PlanSchema, readPlan, requestText, type Plan } from "@/lib/datastudio/prepare/plan";
import { MAX_ANSWER_COLUMNS, MAX_REQUEST, whatIsSent, type ProtocolContext } from "@/lib/datastudio/prepare/send";
import { isTask, type TaskId } from "@/lib/datastudio/prepare/tasks";
import { getVersion, loadVersionData } from "@/lib/datastudio/server";
import { applyAll, OperationSchema, type Operation } from "@/lib/datastudio/transform";
import { DataError, type Dataset } from "@/lib/datastudio/types";
import { createAdminClient } from "@/lib/supabase/admin";
import { cleanFrontMatter } from "@/lib/protocol/front-matter";
import { loadReportProtocol } from "@/lib/writing/protocol-snapshot";

// "Prepare with AI" in Data Studio (lib/datastudio/prepare). The dataset is loaded here and never taken from the browser, and what goes to
// the model is written by whatIsSent: names, labels, types, ranges and counts, never a row. The model's plan is checked against the data
// here, and again in the browser when the preview is made. Nothing is written: an approved step joins the unsaved steps as any other.
// Metered as "data_prepare", which only the paid plans have; the credit ledger enforces it.

export type PrepareResponse = { ok: true; plan: Plan; sent: string; /** Columns left out: private, and beyond the limit. */ private: number; more: number; credits: number } | { ok: false; error: string };

const Input = z.object({
  request: z.string().trim().min(3).max(MAX_REQUEST), task: z.string().refine(isTask).nullable(),
  answersOf: z.array(z.string().max(200)).max(MAX_ANSWER_COLUMNS), replies: z.array(z.object({ question: z.string().max(400), answer: z.string().min(1).max(300) })).max(3),
});

type Supa = Extract<Awaited<ReturnType<typeof requireProject>>, { ok: true }>["supabase"];
async function protocolOf(supabase: Supa, studyId: string): Promise<ProtocolContext> {
  try {
    const p = await loadReportProtocol(supabase, studyId);
    if (!p) return {};
    const { data } = await supabase.from("protocol_variables").select("variable_slug, variable_name, variable_type, role, unit, description").eq("protocol_version_id", p.versionId).order("display_order");
    const rows = (data ?? []) as { variable_slug: string; variable_name: string; variable_type: string; role: string; unit: string | null; description: string | null }[];
    return { design: p.snapshot.study_design ?? null, question: p.snapshot.research_question ?? null, vars: rows.map((v) => ({ slug: v.variable_slug, name: v.variable_name, type: v.variable_type, role: v.role, unit: v.unit, description: v.description })),
      definitions: cleanFrontMatter((p.snapshot as { front_matter?: unknown }).front_matter).definitions ?? [] };
  } catch { return {}; }
}

export async function prepareWithAi(studyId: string, datasetId: string, versionId: string, ops: Operation[], input: z.input<typeof Input>, idempotencyKey: string): Promise<PrepareResponse> {
  const q = Input.safeParse(input);
  if (!isUuid(studyId) || !isUuid(datasetId) || !isUuid(versionId) || !q.success || !Array.isArray(ops) || ops.length > 500 || typeof idempotencyKey !== "string" || idempotencyKey.length < 8 || idempotencyKey.length > 100) return { ok: false, error: "Invalid request." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false, error: "AI help is not configured yet (the ANTHROPIC_API_KEY environment variable is missing)." };

  let data: Dataset;
  try {
    const steps = ops.map((o) => OperationSchema.parse(o));
    data = applyAll(await loadVersionData(await getVersion(studyId, datasetId, versionId)), steps).dataset;
  } catch (e) { return { ok: false, error: e instanceof DataError ? e.message : "The dataset could not be read." }; }

  const ask = { ...q.data, task: q.data.task as TaskId | null };
  const [protocol, { data: row }] = await Promise.all([protocolOf(a.supabase, studyId), a.supabase.from("ds_datasets").select("*").eq("id", datasetId).eq("study_id", studyId).maybeSingle()]);
  const sent = whatIsSent(data, ask, protocol);
  if (!sent.columns.length) return { ok: false, error: "No column here can be used for this. Columns that look private, such as IDs, names and free text, are never sent to AI." };
  const system = PREPARE_SYSTEM + UNTRUSTED_SYSTEM_NOTICE;
  const log = await loadLog(studyId, datasetId).then((l) => l.text).catch(() => "");
  const user = `${requestText(ask)}\n\nDATA:\n${wrapUntrusted(sent.text)}${log ? `\n\nANALYSIS LOG (what was already done to this dataset and why, oldest first):\n${wrapUntrusted(log)}` : ""}`;
  const client = new Anthropic();
  const outcome = await runAiOperation({
    db: createAdminClient(), userId: a.userId, feature: "data_prepare", idempotencyKey, studyId, inputChars: system.length + user.length, untrustedText: `${sent.text}\n${log}`, timeoutMs: 55_000,
    call: async ({ model, maxOutputTokens, signal }) => {
      const r = await callStructured(client, { model, maxTokens: maxOutputTokens, system, user, schema: PlanSchema, effort: "medium", signal });
      return { value: readPlan(r.value, data, ask, cleanRules((row as { checks?: unknown } | null)?.checks)), usage: r.usage };
    },
  });
  if (!outcome.ok) return { ok: false, error: outcome.message };
  return { ok: true, plan: outcome.value, sent: user, private: sent.private, more: sent.more, credits: outcome.chargedCredits };
}
