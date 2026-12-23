// Collectors, form assignments and double entry (plans with team tools: Advanced and Team). Pure helpers and shared wording.

export type FormCollector = { id: string; email: string; name: string | null; status: "invited" | "active"; assigned: boolean; target: number | null; entered: number };
export type MyForm = { form_id: string; title: string; status: "open" | "closed"; project: string; paused: boolean; target: number | null; double_entry: boolean; entered: number; second_waiting: number };
export type CollectorForm = {
  form_id: string; title: string; status: "open" | "closed"; project: string; definition: unknown; version_number: number; target: number | null; double_entry: boolean;
  mine: { record_number: number; created_at: string; status: string; verified: boolean }[];
};
export type Difference = { first: string | null; second: string | null };
export type Mismatch = { response_id: string; record_number: number; first_by: string | null; second_by: string | null; differences: Record<string, Difference> };
export type CrossCheck = { double_entry: boolean; team_tools: boolean; complete: number; verified: number; waiting: number; mismatches: Mismatch[] };

export const COLLECTOR_ERRORS: Record<string, string> = {
  needs_team_tools: "Collectors and double entry are on the Advanced and Team plans.",
  not_allowed: "You do not have access to this.",
  bad_email: "Enter a valid email address.",
  bad_name: "Keep the name under 120 characters.",
  already_member: "This person is already on the project and can enter data as they are.",
  too_many_collectors: "A project can have up to 100 collectors. Remove one first.",
  collector_not_found: "That collector was not found.",
  form_not_found: "That form was not found.",
  bad_target: "The target must be a whole number from 1 to 100,000.",
  invitation_invalid: "This invitation link does not work for the account you are signed in with.",
  not_assigned: "This form is not assigned to you, or collecting is paused.",
  same_person: "Someone other than the person who entered a record first must enter it the second time.",
  not_waiting: "This record no longer needs a second entry.",
  already_entered: "Someone has already entered this record a second time.",
  unresolved: "Choose a value for every difference.",
  form_closed: "This form is closed, so it takes no new responses.",
  response_limit: "The project's responses for this month are used up. Saving starts again next month.",
  storage_full: "The project's storage is full, so this response was not saved. Let the research team know.",
  bad_record: "Some answers could not be saved. Check them and try again.",
};

export const collectorError = (message: string | undefined, fallback: string) => (message && COLLECTOR_ERRORS[message]) || fallback;

/** "12 of 30" or "12 entered". */
export function progressText(entered: number, target: number | null): string {
  return target ? `${entered.toLocaleString("en-GB")} of ${target.toLocaleString("en-GB")}` : `${entered.toLocaleString("en-GB")} entered`;
}

/** A target typed into a box: empty means none; anything else must be a whole number from 1 to 100,000. */
export function parseTarget(v: unknown): { ok: true; value: number | null } | { ok: false } {
  const s = typeof v === "string" ? v.trim() : v === null || v === undefined ? "" : String(v);
  if (!s) return { ok: true, value: null };
  if (!/^\d{1,6}$/.test(s)) return { ok: false };
  const n = Number(s);
  return n >= 1 && n <= 100000 ? { ok: true, value: n } : { ok: false };
}

/** The values chosen for a cross-check, one per differing variable, or the first variable still without a choice. */
export function resolution(differences: Record<string, Difference>, picks: Record<string, string | undefined>): { values: Record<string, string> } | { missing: string } {
  const values: Record<string, string> = {};
  for (const k of Object.keys(differences)) {
    const p = picks[k];
    if (p === undefined) return { missing: k };
    values[k] = p.slice(0, 2000);
  }
  return { values };
}

/** The address a collector opens to accept an invitation. */
export const collectorLink = (site: string, token: string) => `${site.replace(/\/$/, "")}/collect/join/${token}`;

export function collectorInviteText(args: { inviterName: string; projectTitle: string; link: string }): { subject: string; text: string } {
  return {
    subject: `${args.inviterName} asked you to collect data on ToProt`,
    text: [
      `${args.inviterName} asked you to collect data for "${args.projectTitle}" on ToProt.`,
      "",
      "As a data collector you see only the forms assigned to you and the records you enter. Open this link, signed in with this email address (create a free account with it if you need to):",
      args.link,
      "",
      "If you were not expecting this, you can ignore this email.",
    ].join("\n"),
  };
}
