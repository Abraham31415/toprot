// Published forms (reorganisation plan, PR 19): pure helpers shared by the Questionnaires tab, its actions and the tests.

export type FormStatus = "open" | "closed";
export type DcForm = {
  id: string; questionnaire_id: string; questionnaire_version_id: string; status: FormStatus; opened_at: string | null; closed_at: string | null;
  /** The public link (PR 22), when the columns exist. */
  public_token?: string | null; public_on?: boolean; consent_text?: string | null; max_responses?: number | null; closes_on?: string | null;
};
export type DcUsage = {
  plan: string; max_open_forms: number | null; open_forms: number; max_responses_per_month: number; responses_this_month: number;
  max_storage_bytes: number; team_tools: boolean; live_datasets: boolean;
};

export const FORM_ERRORS: Record<string, string> = {
  open_form_limit: "Your plan's open forms are all in use. Close another form first, or upgrade for more.",
  not_allowed: "Only the project's owner and editors can publish forms.",
  questionnaire_not_found: "Save the questionnaire to this project first.",
  form_not_found: "That form was not found.",
};

/** "1 of 1 open forms" style line for the plan's allowance, and whether another form can open. */
export function formAllowance(u: DcUsage | null): { text: string; full: boolean } | null {
  if (!u) return null;
  const forms = u.max_open_forms === null ? `${u.open_forms} open form${u.open_forms === 1 ? "" : "s"}` : `${u.open_forms} of ${u.max_open_forms} open form${u.max_open_forms === 1 ? "" : "s"}`;
  const responses = `${u.responses_this_month.toLocaleString("en-GB")} of ${u.max_responses_per_month.toLocaleString("en-GB")} responses this month`;
  return { text: `${forms} · ${responses}`, full: u.max_open_forms !== null && u.open_forms >= u.max_open_forms };
}

/** What a questionnaire's form row says: not published, open on version n (or an older one), or closed. */
export function formState(form: DcForm | null, latestVersionId: string | null, latestVersion: number, formVersion: number | null): { label: string; newer: boolean } {
  if (!form) return { label: "Not published", newer: false };
  const newer = !!latestVersionId && form.questionnaire_version_id !== latestVersionId;
  const v = formVersion ? ` (version ${formVersion})` : "";
  return { label: form.status === "open" ? `Open for entry${v}` : `Closed${v}`, newer: newer && latestVersion > (formVersion ?? 0) };
}
