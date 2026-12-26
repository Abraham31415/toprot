"use server";

import { projectIdOrNull } from "@/lib/ai/funding";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { USER_MESSAGES, UNTRUSTED_SYSTEM_NOTICE, runAiOperation, wrapUntrusted } from "@/lib/ai";
import { callStructured } from "@/lib/ai/structured";
import { featureFor } from "@/lib/ai/modes";
import { cleanFramework, frameworkFromAi, frameworkText, groupOfRole, type Framework, type FrameworkGroup, type FrameworkVariable } from "./framework";
import { protocolSnapshotText } from "./snapshot-text";
import type { QualitySnapshot } from "./quality";

// AI help in the conceptual framework builder: a suggested framework (related variables grouped into labelled boxes, only the arrows
// the study's objectives and design support) and a check of the framework as it stands. Nothing is saved: the person decides.
// Both are metered like the protocol review ("protocol_review", or its Deep row when the person picks Deep).

export type FrameworkSuggestResult = { error: string; framework?: undefined } | { error?: undefined; framework: Framework; notes: string[]; unplaced: string[] };
export type FrameworkCheckItem = { issue: string; fix: string };
export type FrameworkCheckResult = { error: string; items?: undefined } | { error?: undefined; items: FrameworkCheckItem[] };

const SUGGEST_SYSTEM = `You draft the conceptual framework diagram for a health research protocol from its objectives, design and variables.

Draw it the way health research protocols usually present it: "independent" boxes on the left, one "dependent" box for the outcomes on the right, and one arrow from each independent box to the outcome box. "confounder" boxes are drawn below the main arrows; use them only for a confounder that belongs to none of the groups. Rules:
- Group related variables into one labelled box. Where the researcher gave variables a group, use those groups and their names. Otherwise use headings such as "Sociodemographic factors", "Clinical characteristics", "Treatment", "Comorbidities", "Lifestyle and environment". Keep confounders (role covariate) in the group they belong to, in an "independent" box; they are marked as confounders on the diagram. Put all outcomes in one box unless the objectives treat them as separate outcomes with different determinants.
- Use each variable at most once, by its slug exactly as listed. Leave out identifiers and variables with no place in the framework.
- Follow the variables' roles unless the objectives clearly say otherwise; if you move a variable to another column, say why in a note.
- Draw only arrows the objectives or design support: each box of exposures to the outcomes it is studied against; a confounder box to the outcomes and, where it plausibly affects the exposure too, to that exposure box. If the design implies a mediator, place it in the middle column, say so in its heading, and draw exposure to mediator to outcome.
- Notes: at most 4 short sentences on choices the researcher should check. Never invent variables or cite literature.`;

const CHECK_SYSTEM = `You check the conceptual framework of a health research protocol against its objectives, design and variables. You are not an approver: never call it good or correct, and never give a score.

List only concrete problems, each in one sentence that refers to this protocol, with one concrete fix:
- a variable or concept the objectives name that the framework leaves out, or a framework box with no variable behind it;
- an arrow with no basis in the objectives or design, or an arrow the objectives need that is missing;
- a variable in the wrong column for its role (for example an outcome listed as a confounder);
- a confounder that should also point to the exposure, or a likely mediator drawn as a confounder.
If there is nothing specific to raise, return an empty list. At most 8 findings.`;

const DraftSchema = z.object({
  boxes: z.array(z.object({
    heading: z.string().describe("Short heading for a box of two or more variables; may be empty for one variable."),
    group: z.enum(["independent", "confounder", "dependent"]),
    variables: z.array(z.string()).describe("Variable slugs, exactly as listed."),
  })).max(12),
  arrows: z.array(z.object({ from: z.number().int(), to: z.number().int() }).describe("Box indexes, counted from 0.")).max(30),
  notes: z.array(z.string()).max(4),
});
const CheckSchema = z.object({ findings: z.array(z.object({ issue: z.string(), fix: z.string() })).max(8) });

async function signedInUser(): Promise<string | null> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return user?.id ?? null;
}

const variableLines = (vs: FrameworkVariable[]) => vs.map((v) => `  - slug "${v.variable_slug}": ${v.variable_name} (role: ${v.role}${v.variable_group?.trim() ? `; group: ${v.variable_group.trim()}` : ""})`).join("\n");

/** A suggested framework for the study's variables. Nothing changes until the person chooses to use it. */
export async function suggestFramework(
  snapshot: QualitySnapshot, variables: FrameworkVariable[], titles: Record<FrameworkGroup, string>, idempotencyKey: string, mode: unknown = "standard", studyId: string | null = null,
): Promise<FrameworkSuggestResult> {
  const usable = variables.filter((v) => v.variable_name.trim() && groupOfRole(v.role)).slice(0, 60);
  if (!usable.length) return { error: "Give your variables roles (exposure, covariate or outcome) first." };
  if (!process.env.ANTHROPIC_API_KEY) return { error: "AI suggestions aren't configured yet (the ANTHROPIC_API_KEY environment variable is missing)." };
  const userId = await signedInUser();
  if (!userId) return { error: USER_MESSAGES.unauthenticated };

  const system = SUGGEST_SYSTEM + UNTRUSTED_SYSTEM_NOTICE;
  const rawText = `${protocolSnapshotText(snapshot)}\n\nVariables for the framework:\n${variableLines(usable)}`;
  const userContent = `${wrapUntrusted(rawText)}\n\nDraft the conceptual framework.`;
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
      const r = await callStructured(client, { model, maxTokens: maxOutputTokens, system, user: userContent, schema: DraftSchema, effort: "medium", signal });
      return { value: r.value, usage: r.usage };
    },
  });
  if (!outcome.ok) return { error: outcome.message };
  const framework = cleanFramework(frameworkFromAi(outcome.value, usable, titles));
  if (!framework.boxes.length) return { error: "The AI's suggestion didn't use your variables. Try again." };
  const placed = new Set(framework.boxes.flatMap((b) => (b.items ? b.items.map((i) => i.variable) : [b.variable])));
  return {
    framework,
    notes: outcome.value.notes.map((n) => n.trim()).filter(Boolean),
    unplaced: usable.filter((v) => !placed.has(v.variable_slug)).map((v) => v.variable_name),
  };
}

/** A check of the framework as it stands against the objectives, design and variables. */
export async function checkFramework(
  snapshot: QualitySnapshot, framework: Framework, variables: FrameworkVariable[], idempotencyKey: string, mode: unknown = "standard", studyId: string | null = null,
): Promise<FrameworkCheckResult> {
  const fw = cleanFramework(framework);
  if (!fw.boxes.length) return { error: "Draw the framework first." };
  if (!process.env.ANTHROPIC_API_KEY) return { error: "AI checks aren't configured yet (the ANTHROPIC_API_KEY environment variable is missing)." };
  const userId = await signedInUser();
  if (!userId) return { error: USER_MESSAGES.unauthenticated };

  const system = CHECK_SYSTEM + UNTRUSTED_SYSTEM_NOTICE;
  const rawText = `${protocolSnapshotText(snapshot)}\n\nVariables and their roles:\n${variableLines(variables.slice(0, 60))}\n\nThe conceptual framework as drawn:\n${frameworkText(fw).join("\n")}`;
  const client = new Anthropic();
  const outcome = await runAiOperation({
    db: createAdminClient(),
    // The project, so a team project's shared credits pay for the request (lib/ai/ledger.ts projectFundingTeam).
    studyId: projectIdOrNull(studyId),
    userId,
    feature: featureFor("protocol_review", mode),
    idempotencyKey,
    inputChars: system.length + rawText.length,
    untrustedText: rawText,
    call: async ({ model, maxOutputTokens, signal }) => {
      const r = await callStructured(client, { model, maxTokens: maxOutputTokens, system, user: wrapUntrusted(rawText), schema: CheckSchema, effort: "high", signal });
      return { value: r.value, usage: r.usage };
    },
  });
  if (!outcome.ok) return { error: outcome.message };
  return { items: outcome.value.findings.filter((f) => f.issue.trim()).map((f) => ({ issue: f.issue.trim(), fix: f.fix.trim() })) };
}
