// Published forms (reorganisation plan, PR 19): pure helpers shared by the Questionnaires tab, its actions and the tests.

export type FormStatus = "open" | "closed";
export type DcForm = {
  id: string; questionnaire_id: string; questionnaire_version_id: string; status: FormStatus; opened_at: string | null; closed_at: string | null;
  /** The public link (PR 22), when the columns exist. */
  public_token?: string | null; public_on?: boolean; consent_text?: string | null; max_responses?: number | null; closes_on?: string | null;
};
export type DcUsage = {
  plan: string; max_open_forms: number | null; open_forms: number; max_responses_per_month: number; responses_this_month: number;
  /** The plan's one storage total (shared with Data Studio datasets and project documents) and what it holds now. */
  max_storage_bytes: number; storage_used?: number; storage_scope?: "personal" | "team";
  team_tools: boolean; live_datasets: boolean;
};

export const FORM_ERRORS: Record<string, string> = {
  open_form_limit: "Your plan's open forms are all in use. Close another form first, or upgrade for more.",
  storage_full: "Your plan's storage is full. Delete datasets or documents you no longer need, or upgrade for more.",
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

/** The plan's data collection use as meters (PR 27): label, used, limit (null for no limit) and a message when it is full. */
export function allowanceMeters(u: DcUsage | null): { label: string; used: number; max: number | null; full: string | null; unit?: "bytes" }[] {
  if (!u) return [];
  const storage = typeof u.storage_used === "number" ? [{
    label: u.storage_scope === "team" ? "Team storage" : "Storage", used: u.storage_used, max: u.max_storage_bytes, unit: "bytes" as const,
    full: u.storage_used >= u.max_storage_bytes ? "Storage is full, so new responses are paused. Delete datasets or documents you no longer need, or upgrade for more." : null,
  }] : [];
  return [
    { label: "Open forms", used: u.open_forms, max: u.max_open_forms, full: u.max_open_forms !== null && u.open_forms >= u.max_open_forms ? "Close a form to open another, or upgrade for more." : null },
    { label: "Responses this month", used: u.responses_this_month, max: u.max_responses_per_month, full: u.responses_this_month >= u.max_responses_per_month ? "New responses are paused until next month, or upgrade for more. Nothing collected is lost." : null },
    ...storage,
  ];
}
