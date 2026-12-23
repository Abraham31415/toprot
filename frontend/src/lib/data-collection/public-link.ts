import { createHash } from "node:crypto";

// Public survey links (reorganisation plan, PR 22). Server only.

/** A public link's token: 64 lower-case hex characters. */
export const isPublicToken = (t: unknown): t is string => typeof t === "string" && /^[0-9a-f]{64}$/.test(t);

/**
 * A one-way hash of the respondent's network address, different for every form, so answers from one place can be slowed down without
 * the address itself being stored.
 */
export function addressHash(address: string | null, token: string): string {
  const salt = process.env.PUBLIC_FORM_SALT ?? "toprot-public-forms";
  return createHash("sha256").update(`${salt}:${token}:${address ?? "unknown"}`).digest("hex");
}

export const PUBLIC_ERRORS: Record<string, string> = {
  form_closed: "This survey is closed.",
  storage_full: "This survey cannot take more answers right now. Please let the research team know.",
  form_full: "This survey has all the responses it needs. Thank you.",
  form_not_found: "This survey link is not active.",
  too_many: "Several answers came from this network in the last hour. Please try again later.",
  response_limit: "This survey cannot take more answers this month. Please try again later.",
  bad_record: "Some answers could not be saved. Check them and try again.",
  consent_required: "Write the consent text respondents see before they start.",
  consent_too_long: "Keep the consent text under 4,000 characters.",
  bad_cap: "The response cap must be a whole number from 1.",
};

/** A starting consent text the researcher edits; never shown to respondents unless they save it. */
export function defaultConsent(title: string): string {
  return `You are invited to answer the survey "${title}". It takes a few minutes. Taking part is voluntary: you may stop at any time, and you may leave out any question that is not required. Your answers are used only for this study and are kept confidential.\n\nBy continuing, you agree to take part.`;
}
