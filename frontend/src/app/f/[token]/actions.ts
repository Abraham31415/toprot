"use server";

import { headers } from "next/headers";
import type { Answers } from "@/lib/builders/questionnaire-preview";
import { entryProblem, questionsOf, toRecord } from "@/lib/data-collection/entry";
import { PUBLIC_ERRORS, addressHash, isPublicToken } from "@/lib/data-collection/public-link";
import { createAdminClient } from "@/lib/supabase/admin";
import { noteLimitHit } from "@/lib/analytics/usage-count";

/** Saves a public response (PR 22): checked against the form's questionnaire, then stored with the consent given on the first screen. */
export async function submitPublicResponse(token: string, consented: boolean, answers: Answers, others: Record<string, string>): Promise<{ error?: string }> {
  if (!isPublicToken(token)) return { error: PUBLIC_ERRORS.form_not_found };
  if (consented !== true) return { error: "Agree to take part on the first screen before sending." };
  const db = createAdminClient();
  const { data: form } = await db.rpc("dc_public_form", { p_token: token });
  if (!form) return { error: PUBLIC_ERRORS.form_not_found };
  const f = form as { definition: unknown; closed: string | null };
  if (f.closed) return { error: PUBLIC_ERRORS[`form_${f.closed}`] ?? PUBLIC_ERRORS.form_closed };
  const qs = questionsOf(f.definition);
  if (!qs) return { error: PUBLIC_ERRORS.form_not_found };
  const problem = entryProblem(qs, answers ?? {}, others ?? {});
  if (problem) return { error: `${problem.n ? `Question ${problem.n}: ` : ""}${problem.message}` };
  const h = await headers();
  const address = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || null;
  const { error } = await db.rpc("dc_public_submit", { p_token: token, p_answers: toRecord(qs, answers, others ?? {}), p_address_hash: addressHash(address, token) });
  if (error) { await noteLimitHit(error.message); return { error: PUBLIC_ERRORS[error.message] ?? "Your answers could not be sent. Please try again." }; }
  return {};
}
