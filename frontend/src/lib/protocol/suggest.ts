"use server";

import { countryName, siteRegion } from "./sites";
import { designDetailLines } from "./design-details";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { AiCallFailure, USER_MESSAGES, UNTRUSTED_SYSTEM_NOTICE, runAiOperation, usageFromAnthropic, wrapUntrusted } from "@/lib/ai";
import type { QualitySnapshot } from "./quality";
import { SUGGEST_FIELDS, type SuggestField, type SuggestResult } from "./suggest-fields";

const SYSTEM_PROMPT = `You draft wording for one field of a health research protocol that a student is writing. The student chooses what to keep, so give them precise, ready-to-use text, not advice about how to write it.

Rules:
- Be specific to THIS study: use its title, design, site, population and anything already written. Never write generic textbook text that would fit any study.
- Be concise and precise. Use the formal register of a protocol submitted to a university research ethics committee. No preamble, no headings, no markdown, no bullet characters inside strings.
- Objectives are SMART: each starts with "To" and an action verb (determine, describe, assess, estimate, compare, identify), names the measurable outcome, the population and the setting. For observational studies use one general objective and 2 to 4 specific objectives; the specific objectives together must fully answer the general one.
- Keep everything consistent with what is already written in other sections, and with the study design.
- Never invent numbers, prevalence figures, citations, approval numbers or names. Where a figure from the literature or the site is needed, write a placeholder in square brackets such as [prevalence from literature] or [number of patients seen per month].
- If the protocol so far is too sparse to say anything specific, still return your best suggestions based on the title, and keep them short.`;

const TextSchema = z.object({
  options: z.array(z.string().describe("A complete, ready-to-use value for the field.")).min(1).max(3),
});
const ListSchema = z.object({
  items: z.array(z.string().describe("One item, a single sentence or phrase.")).min(1).max(10),
});
const ObjectivesSchema = z.object({
  general: z.string().describe("The general (or primary) objective."),
  specific: z.array(z.string()).min(1).max(5).describe("Specific (or secondary) objectives."),
});
const VariablesSchema = z.object({
  items: z
    .array(
      z.object({
        name: z.string().describe("Short variable name in plain words, e.g. Age, Intraocular pressure."),
        type: z.enum(["continuous", "categorical", "binary", "ordinal", "date", "text"]),
        role: z.enum(["exposure", "outcome", "covariate", "identifier", "other"]),
        unit: z.string().describe("Unit of measurement, or an empty string if none."),
      }),
    )
    .min(1)
    .max(20),
});

function snapshotText(s: QualitySnapshot): string {
  const v = (x: string | undefined) => (x && x.trim() ? x.trim() : "(not written yet)");
  const lines = [
    `Study title: ${v(s.study_title)}`,
    `Study design: ${v(s.study_design)}`,
    `Site: ${v(s.site)}`,
    ...(s.sites?.[0]?.country ? [`Country and region of the first site: ${countryName(s.sites[0].country)}, ${siteRegion(s.sites[0])}`] : []),
    `Research question: ${v(s.research_question)}`,
    "Objectives:",
    ...(s.objectives.filter((o) => o.description.trim()).length
      ? s.objectives.filter((o) => o.description.trim()).map((o) => `  - [${o.objective_type === "primary" ? "general/primary" : "specific/secondary"}] ${o.description}`)
      : ["  (none yet)"]),
    `Target population: ${v(s.target_population)}`,
    `Setting: ${v(s.setting)}`,
    `Inclusion criteria: ${s.inclusion_criteria.filter((c) => c.trim()).join("; ") || "(none yet)"}`,
    `Exclusion criteria: ${s.exclusion_criteria.filter((c) => c.trim()).join("; ") || "(none yet)"}`,
    "Variables:",
    ...(s.variables.filter((x) => x.variable_name.trim()).length
      ? s.variables.filter((x) => x.variable_name.trim()).map((x) => `  - ${x.variable_name} (${x.variable_type}, ${x.role}${x.unit ? `, ${x.unit}` : ""})`)
      : ["  (none yet)"]),
    `Statistical methods: ${v(s.statistical_methods)}`,
    `Primary analysis: ${v(s.primary_analysis)}`,
    `Sample size design: ${s.sample_size_inputs?.design_type ?? "(not chosen)"}`,
    `Calculated sample size: ${s.calculated_sample_size ?? "(not calculated)"}`,
    `Data collection methods: ${v(s.data_collection_methods)}`,
    `Data sources: ${v(s.data_sources)}`,
    `Data management plan: ${v(s.data_management_plan)}`,
    `Ethical approval body: ${v(s.ethical_approval_body)}`,
    `Consent process: ${v(s.consent_process)}`,
    ...designDetailLines(s.study_design, s.design_details),
  ];
  return lines.join("\n");
}

/**
 * Drafts suggestions for one protocol field from everything written so far. Nothing is saved: the person picks what to use.
 * Metered by the AI credit system like the reviewer questions (feature "protocol_suggest").
 */
export async function suggestProtocolField(
  field: SuggestField,
  snapshot: QualitySnapshot,
  idempotencyKey: string,
): Promise<SuggestResult> {
  const spec = SUGGEST_FIELDS[field];
  if (!spec) return { error: "Unknown field." };
  if (!process.env.ANTHROPIC_API_KEY) {
    return { error: "AI suggestions aren't configured yet (the ANTHROPIC_API_KEY environment variable is missing)." };
  }
  if (!snapshot.study_title.trim() && !snapshot.research_question.trim()) {
    return { error: "Write the study title first, so suggestions can be specific to your study." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: USER_MESSAGES.unauthenticated };

  const system = SYSTEM_PROMPT + UNTRUSTED_SYSTEM_NOTICE;
  const rawText = snapshotText(snapshot);
  const task = `Field to draft: ${spec.label}.\n${spec.instruction}`;
  const userContent = `${wrapUntrusted(rawText)}\n\n${task}`;
  const schema =
    spec.kind === "text" ? TextSchema : spec.kind === "list" ? ListSchema : spec.kind === "objectives" ? ObjectivesSchema : VariablesSchema;
  const client = new Anthropic();

  const outcome = await runAiOperation({
    db: createAdminClient(),
    userId: user.id,
    feature: "protocol_suggest",
    idempotencyKey,
    inputChars: system.length + userContent.length,
    untrustedText: rawText,
    call: async ({ model, maxOutputTokens, signal }) => {
      let response;
      try {
        response = await client.messages.parse(
          {
            model,
            max_tokens: maxOutputTokens,
            system,
            messages: [{ role: "user", content: userContent }],
            output_config: { format: zodOutputFormat(schema as typeof TextSchema) },
          },
          { signal },
        );
      } catch (err) {
        throw new AiCallFailure((err as Error).message, "provider_error");
      }
      const usage = usageFromAnthropic(response.usage);
      if (!response.parsed_output) throw new AiCallFailure("unparseable model output", "invalid_output", usage);
      return { value: response.parsed_output as unknown, usage };
    },
  });

  if (!outcome.ok) return { error: outcome.message };
  const out = outcome.value as Record<string, unknown>;
  switch (spec.kind) {
    case "text":
      return { kind: "text", options: (out.options as string[]).map((t) => t.trim()).filter(Boolean) };
    case "list":
      return { kind: "list", items: (out.items as string[]).map((t) => t.trim()).filter(Boolean) };
    case "objectives":
      return { kind: "objectives", general: String(out.general).trim(), specific: (out.specific as string[]).map((t) => t.trim()).filter(Boolean) };
    case "variables":
      return { kind: "variables", items: out.items as z.infer<typeof VariablesSchema>["items"] };
  }
}
