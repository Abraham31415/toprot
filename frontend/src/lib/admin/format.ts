// Formatting and wording shared by the admin pages. Missing data is shown as "Not available", never as zero.

export const NA = "Not available";

export const num = (n: number | string | null | undefined): string => (n === null || n === undefined || n === "" ? NA : Number(n).toLocaleString("en-GB"));
export const dec = (n: number | string | null | undefined, digits = 1): string => (n === null || n === undefined || n === "" ? NA : Number(n).toLocaleString("en-GB", { minimumFractionDigits: digits, maximumFractionDigits: digits }));

export function money(amount: number | string | null | undefined, currency = "USD", digits = 2): string {
  if (amount === null || amount === undefined || amount === "") return NA;
  try { return new Intl.NumberFormat("en-GB", { style: "currency", currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(Number(amount)); }
  catch { return `${Number(amount).toFixed(digits)} ${currency}`; }
}

/** Lists amounts in each currency ("US$12.98, KES 1,000") because currencies are never converted or added together. */
export const moneyList = (rows: { currency: string; amount: number | string }[] | null | undefined): string =>
  !rows || rows.length === 0 ? money(0) : rows.map((r) => money(r.amount, r.currency)).join(" + ");

export function pct(part: number, whole: number, digits = 1): string {
  if (!whole) return NA;
  return `${((100 * part) / whole).toFixed(digits)}%`;
}

export function dateTime(iso: string | null | undefined, tz = "UTC"): string {
  if (!iso) return "-";
  return new Date(iso).toLocaleString("en-GB", { timeZone: tz, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
export function date(iso: string | null | undefined, tz = "UTC"): string {
  if (!iso) return "-";
  return new Date(iso).toLocaleDateString("en-GB", { timeZone: tz, day: "numeric", month: "short", year: "numeric" });
}

/** Turns what the database or a guard says into a sentence an administrator can act on. */
export function adminErrorMessage(raw: string): string {
  const m = raw.toLowerCase();
  const table: [string, string][] = [
    ["not_admin", "You are not an administrator."],
    ["read_only_admin", "Your administrator role is read-only, so you cannot make changes."],
    ["reason_required", "Give a reason of at least 10 characters. It is saved in the audit log."],
    ["rate_limited", "Too many changes in the last hour. Wait before making more."],
    ["cannot_suspend_admin", "Administrators cannot be suspended, and you cannot suspend yourself."],
    ["unknown_user", "That account does not exist."],
    ["credits_out_of_range", "That number of credits is outside the allowed range for one grant."],
    ["expiry_out_of_range", "Choose an expiry between 1 and 365 days."],
    ["daily_limit_reached", "This would exceed your daily limit for promotional credits."],
    ["not_a_grant", "Only promotional grants can be taken back, not purchases."],
    ["already_expired", "That grant has already expired or been removed."],
    ["credits_in_use", "Some of those credits are being used by a running request. Try again shortly."],
    ["setting_not_editable", "That setting cannot be changed here."],
    ["invalid_value", "That value is outside the allowed range."],
    ["plan_not_found", "That plan has no limits row yet."],
    ["unknown_feature", "That AI feature does not exist."],
    ["unknown_thread", "That conversation does not exist."],
    ["invalid_recipient", "Enter one valid email address."],
    ["invalid_subject", "Enter a subject of up to 200 characters."],
    ["invalid_body", "Write a message of up to 20,000 characters."],
    ["invalid_sender", "SUPPORT_FROM_EMAIL is not a valid address. Fix it in Vercel and redeploy."],
    ["unknown_broadcast", "That group email does not exist."],
    ["unknown_email", "That automatic email does not exist."],
    ["not_a_draft", "That group email is no longer a draft, so it cannot be changed, tested or sent again."],
    ["not_sending", "That group email is not being sent, so there is nothing to stop."],
    ["invalid_audience", "Choose who gets the email: everyone, a plan, or at least one person."],
    ["too_many_recipients", "That is more people than one group email may go to (see broadcast_max_recipients in Settings)."],
    ["no_recipients", "Nobody in this audience can be emailed (everyone is unsubscribed, suspended or unconfirmed)."],
    ["audience_changed", "The number of recipients changed since the page was loaded (someone joined, left or unsubscribed). Check the new number and confirm again."],
    ["invalid_source_name", "Give the source a name of up to 120 characters."],
    ["invalid_source_kind", "Choose what kind of source this is."],
    ["duplicate_source", "A source with that name already exists. Choose another name."],
    ["unknown_source", "That source does not exist."],
    ["invalid_basis", "Choose a legal basis: consent, legitimate interest or existing relationship."],
    ["no_rows", "The file has no contacts to import."],
    ["too_many_rows", "That file has more rows than one import may contain (see lead_import_max_rows)."],
    ["unknown_lead", "That lead does not exist."],
    ["unknown_fact", "That fact does not exist."],
    ["invalid_country", "Enter the country as a two-letter code, such as UG or GB."],
    ["invalid_position", "Choose a position from the list."],
    ["invalid_fact_kind", "Choose whether the fact is verified or reported, and what it is about."],
    ["verified_needs_link", "A verified fact needs the link to the page that shows it."],
    ["invalid_fact_text", "Write the fact in up to 500 characters."],
    ["exclude_reason_required", "Say briefly why this lead is excluded."],
    ["draft_not_allowed", "This lead cannot have or approve a draft now: it is not contactable, scores too low, lacks verified facts or already has a draft."],
    ["draft_without_facts", "The draft cites no verified fact, so it was not saved."],
    ["draft_cites_unknown_fact", "The draft cites a fact that is not a verified fact of this lead, so it was not saved."],
    ["invalid_draft", "Each subject needs 1 to 200 characters and each email 1 to 5,000."],
    ["unknown_draft", "That draft does not exist or was rejected."],
    ["invalid_campaign_name", "Give the campaign a name of up to 120 characters."],
    ["unknown_campaign", "That campaign does not exist."],
    ["campaign_not_draft", "That campaign has already started, so it cannot be started again."],
    ["campaign_state", "That campaign cannot be changed that way now."],
    ["files_too_large", "The files together are larger than 15 MB, the most one email may carry."],
    ["too_many_files", "Attach at most 5 files to one email."],
    ["file_not_ready", "One of the files is not ready to attach (still uploading, not checked, or removed). Check Files for emails."],
    ["file_mismatch", "The uploaded file is not the file that was declared (its size or SHA-256 differs). Add it again."],
    ["file_too_large", "Files for emails can be up to 10 MB."],
    ["invalid_file_name", "Give the file a name of up to 120 characters, without slashes."],
    ["unknown_file", "That file does not exist or has been removed."],
    ["email_quota_reached", "Today's or this month's email quota is used up, so nothing was sent. Raise the Resend limits in Settings if your plan allows more."],
  ];
  for (const [k, v] of table) if (m.includes(k)) return v;
  return "The change could not be made. Nothing was changed.";
}

/** Does the text look like it came from a request to change something sensitive without a reason? Used by the forms before submitting. */
export const hasReason = (s: unknown): s is string => typeof s === "string" && s.trim().length >= 10;
