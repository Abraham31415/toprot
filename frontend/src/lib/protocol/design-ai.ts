"use server";

import { SCIENTIFIC_STYLE } from "@/lib/ai/style";
import { projectIdOrNull } from "@/lib/ai/funding";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { USER_MESSAGES, UNTRUSTED_SYSTEM_NOTICE, runAiOperation, wrapUntrusted } from "@/lib/ai";
import { callStructured } from "@/lib/ai/structured";
import { featureFor } from "@/lib/ai/modes";
import { DESIGN_FIELDS, cleanDesignDetails, fieldsForDesign } from "./design-details";
import { designFieldList, designFieldTask, guidelineFor } from "./design-ai-spec";
import { protocolSnapshotText } from "./snapshot-text";
import type { QualitySnapshot } from "./quality";

// AI help on the design-specific methods fields (Design details): a suggestion for one field, and a check of the whole section
// against the reporting guideline for the design and the rest of the protocol. Nothing is saved: the person decides what to use.

export type DesignSuggestResult =
  | { error: string; kind?: undefined }
  | { error?: undefined; kind: "text"; options: string[] }
  | { error?: undefined; kind: "pick"; choice: string; reason: string };

export type DesignCheckItem = { field: string | null; label: string | null; issue: string; fix: string };
export type DesignCheckResult = { error: string; items?: undefined } | { error?: undefined; guideline: string; items: DesignCheckItem[] };

const SUGGEST_SYSTEM = `You help a health researcher write the methods of their study protocol, one field at a time. They choose what to keep, so give precise, ready-to-use text in the formal register of a protocol for a research ethics committee, not advice about how to write it.

Rules:
- Be specific to THIS study: its design, objectives, population, sites and country, variables and sample size. Never write generic text that would fit any study.
- Keep everything consistent with what is already written elsewhere in the protocol.
- Never invent numbers, prevalence figures, citations, approval or registration numbers, names of people, or facts about a patient. Where a figure is needed, write a placeholder in square brackets such as [number of patients seen per month].
- No preamble, headings, markdown or bullet characters inside strings.

${SCIENTIFIC_STYLE}`;

const CHECK_SYSTEM = `You check the design-specific methods of a health research protocol before it goes to a supervisor or ethics committee. You are not an approver: never call the protocol good, sound, acceptable or adequate, and never give a score or verdict.

List only concrete problems in what is written:
- gaps: an item of the named reporting guideline that a protocol of this design should cover and that the methods leave out or leave vague;
- clashes: methods that do not fit the objectives, population, sites, sample size, variables or planned analysis written elsewhere in the protocol.
Each finding names the field it belongs to, states the problem in one sentence that refers to this protocol, and gives one concrete fix. Do not repeat a finding. Skip anything generic. If there is nothing specific to raise, return an empty list. At most 10 findings.`;

const TextSchema = z.object({ options: z.array(z.string()).min(1).max(3) });
const PickSchema = z.object({
  choice: z.string().describe("The chosen option, written exactly as in the list when it comes from the list."),
  reason: z.string().describe("One sentence on why it fits this study."),
});
const CheckSchema = z.object({
  findings: z.array(z.object({
    field: z.string().describe("The key of the field this is about, from the list given, or \"general\"."),
    issue: z.string(),
    fix: z.string(),
  })).max(10),
});

async function signedInUser(): Promise<string | null> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return user?.id ?? null;
}

/** Suggestions for one design field, from the protocol so far. Metered as a protocol suggestion ("protocol_suggest"). */
export async function suggestDesignField(key: string, snapshot: QualitySnapshot, idempotencyKey: string, studyId: string | null = null): Promise<DesignSuggestResult> {
  const details = cleanDesignDetails(snapshot.design_details);
  const current = details[key] ?? "";
  const spec = designFieldTask(key, current);
  if ("error" in spec) return { error: spec.error };
  if (!fieldsForDesign(snapshot.study_design).some((f) => f.key === key)) return { error: "This field isn't part of the current study design." };
  if (!process.env.ANTHROPIC_API_KEY) return { error: "AI suggestions aren't configured yet (the ANTHROPIC_API_KEY environment variable is missing)." };
  if (spec.mode !== "tidy" && !snapshot.study_title.trim() && !snapshot.research_question.trim()) {
    return { error: "Write the study title first, so suggestions can be specific to your study." };
  }
  const userId = await signedInUser();
  if (!userId) return { error: USER_MESSAGES.unauthenticated };

  const system = SUGGEST_SYSTEM + UNTRUSTED_SYSTEM_NOTICE;
  const rawText = `${protocolSnapshotText(snapshot)}${current.trim() ? `\n\nCurrent text of this field:\n${current.trim()}` : ""}`;
  const userContent = `${wrapUntrusted(rawText)}\n\n${spec.task}`;
  const client = new Anthropic();
  const pick = spec.mode === "pick";

  const outcome = await runAiOperation({
    db: createAdminClient(),
    // The project, so a team project's shared credits pay for the request (lib/ai/ledger.ts projectFundingTeam).
    studyId: projectIdOrNull(studyId),
    userId,
    feature: "protocol_suggest",
    idempotencyKey,
    inputChars: system.length + userContent.length,
    untrustedText: rawText,
    call: async ({ model, maxOutputTokens, signal }) => {
      const r = pick
        ? await callStructured(client, { model, maxTokens: maxOutputTokens, system, user: userContent, schema: PickSchema, effort: "medium", signal })
        : await callStructured(client, { model, maxTokens: maxOutputTokens, system, user: userContent, schema: TextSchema, effort: "medium", signal });
      return { value: r.value as unknown, usage: r.usage };
    },
  });
  if (!outcome.ok) return { error: outcome.message };
  if (pick) {
    const v = outcome.value as z.infer<typeof PickSchema>;
    return { kind: "pick", choice: v.choice.trim(), reason: v.reason.trim() };
  }
  const options = (outcome.value as z.infer<typeof TextSchema>).options.map((t) => t.trim()).filter(Boolean);
  return options.length ? { kind: "text", options } : { error: "The AI gave no usable suggestion. Try again." };
}

/**
 * Checks the Design details section against the reporting guideline for the design and the rest of the protocol. Metered like
 * the protocol review ("protocol_review", or its Deep row when the person picks Deep).
 */
export async function checkDesignSection(snapshot: QualitySnapshot, idempotencyKey: string, mode: unknown = "standard", studyId: string | null = null): Promise<DesignCheckResult> {
  const guideline = guidelineFor(snapshot.study_design);
  const fieldLines = designFieldList(snapshot.study_design);
  if (!guideline || !fieldLines.length) return { error: "This study design has no design-specific methods to check." };
  if (!process.env.ANTHROPIC_API_KEY) return { error: "AI checks aren't configured yet (the ANTHROPIC_API_KEY environment variable is missing)." };
  if (!Object.keys(cleanDesignDetails(snapshot.design_details)).length) return { error: "Write at least one field in this section first." };
  const userId = await signedInUser();
  if (!userId) return { error: USER_MESSAGES.unauthenticated };

  const system = CHECK_SYSTEM + UNTRUSTED_SYSTEM_NOTICE;
  const rawText = protocolSnapshotText(snapshot);
  const userContent = `${wrapUntrusted(rawText)}\n\nReporting guideline: ${guideline}.\nDesign fields (key: label):\n${fieldLines.join("\n")}`;
  const client = new Anthropic();

  const outcome = await runAiOperation({
    db: createAdminClient(),
    // The project, so a team project's shared credits pay for the request (lib/ai/ledger.ts projectFundingTeam).
    studyId: projectIdOrNull(studyId),
    userId,
    feature: featureFor("protocol_review", mode),
    idempotencyKey,
    inputChars: system.length + userContent.length,
    untrustedText: rawText,
    call: async ({ model, maxOutputTokens, signal }) => {
      const r = await callStructured(client, { model, maxTokens: maxOutputTokens, system, user: userContent, schema: CheckSchema, effort: "high", signal });
      return { value: r.value, usage: r.usage };
    },
  });
  if (!outcome.ok) return { error: outcome.message };
  const shown = new Set(fieldsForDesign(snapshot.study_design).map((f) => f.key));
  const items = outcome.value.findings
    .filter((f) => f.issue.trim())
    .map((f) => {
      const key = shown.has(f.field) ? f.field : null;
      return { field: key, label: key ? DESIGN_FIELDS[key].label : null, issue: f.issue.trim(), fix: f.fix.trim() };
    });
  return { guideline, items };
}
