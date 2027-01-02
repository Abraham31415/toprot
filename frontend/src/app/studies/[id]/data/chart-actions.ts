"use server";

import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";
import { UNTRUSTED_SYSTEM_NOTICE, runAiOperation, wrapUntrusted } from "@/lib/ai";
import { callStructured } from "@/lib/ai/structured";
import type { ChartSpec } from "@/lib/datastudio/chart-builder";
import { CHART_SYSTEM, ChartSuggestionSchema, MAX_CHART_REQUEST, chartText, readChart } from "@/lib/datastudio/chart-ai";
import { getVersion, loadVersionData } from "@/lib/datastudio/server";
import { DataError, type Dataset } from "@/lib/datastudio/types";
import { createAdminClient } from "@/lib/supabase/admin";

// "Describe your chart" in the Visualization Studio (lib/datastudio/chart-ai.ts). The saved version is loaded here, never taken from the
// browser; AI is sent the request and the columns' names, labels, types, ranges and counts, never a row. It names a chart type and
// columns; the chart is drawn here once to check it, and drawn again in the browser from the data. Metered as "data_analyse", the same
// feature as Analyse with AI, on the paid plans.

export type ChartResponse = { ok: true; spec: ChartSpec; reason: string; message: string; sent: string; credits: number } | { ok: false; error: string };

const Input = z.object({ request: z.string().trim().min(3).max(MAX_CHART_REQUEST) });

export async function suggestChart(studyId: string, datasetId: string, versionId: string, input: z.input<typeof Input>, idempotencyKey: string): Promise<ChartResponse> {
  const q = Input.safeParse(input);
  if (!isUuid(studyId) || !isUuid(datasetId) || !isUuid(versionId) || !q.success || typeof idempotencyKey !== "string" || idempotencyKey.length < 8 || idempotencyKey.length > 100) return { ok: false, error: "Invalid request." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false, error: "AI help is not configured yet (the ANTHROPIC_API_KEY environment variable is missing)." };

  let data: Dataset;
  try { data = await loadVersionData(await getVersion(studyId, datasetId, versionId)); } catch (e) { return { ok: false, error: e instanceof DataError ? e.message : "The dataset could not be read." }; }
  const sent = chartText(data, q.data.request);
  if (!sent.columns.length) return { ok: false, error: "No column here can be used. Columns that look private, such as IDs, names and free text, are never sent to AI." };
  const system = CHART_SYSTEM + UNTRUSTED_SYSTEM_NOTICE;
  const user = `Choose the chart.\n\nDATA:\n${wrapUntrusted(sent.text)}`;
  const client = new Anthropic();
  const outcome = await runAiOperation({
    db: createAdminClient(), userId: a.userId, feature: "data_analyse", idempotencyKey, studyId, inputChars: system.length + user.length, untrustedText: sent.text, timeoutMs: 45_000,
    call: async ({ model, maxOutputTokens, signal }) => {
      const r = await callStructured(client, { model, maxTokens: maxOutputTokens, system, user, schema: ChartSuggestionSchema, effort: "low", signal });
      return { value: { chart: readChart(r.value.chart, data), message: r.value.message }, usage: r.usage };
    },
  });
  if (!outcome.ok) return { ok: false, error: outcome.message };
  const { chart, message } = outcome.value;
  if (!chart.ok) return { ok: false, error: `${message ? `${message.trim().slice(0, 300)} ` : ""}The chart AI chose could not be drawn: ${chart.error}` };
  return { ok: true, spec: chart.spec, reason: chart.reason, message: message.replace(/\s+/g, " ").trim().slice(0, 300), sent: user, credits: outcome.chargedCredits };
}
