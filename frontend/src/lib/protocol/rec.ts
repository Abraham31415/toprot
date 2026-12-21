// The "REC approved" mark (reorganisation plan, PR 15). The REC is outside ToProt: the researcher marks the version once the REC
// approves it. Pure helpers, shared by the panel, the server action and the tests.

export const REC_LETTER_TYPES: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };
export const REC_LETTER_MAX_BYTES = 10 * 1024 * 1024;
export const REC_REFERENCE_MAX = 200;

/** Where an approval letter is stored in the protocol-outputs bucket: inside the version's own folder. */
export function recLetterPath(studyId: string, versionId: string, id: string, mime: string): string | null {
  const ext = REC_LETTER_TYPES[mime];
  return ext ? `${studyId}/${versionId}/rec-approval-letter-${id}.${ext}` : null;
}

/** Whether a stored path is a letter of this version, so a path from the browser can never point anywhere else. */
export function isRecLetterPath(path: string, studyId: string, versionId: string): boolean {
  return new RegExp(`^${studyId}/${versionId}/rec-approval-letter-[0-9a-f-]{36}\\.(pdf|jpg|png)$`).test(path);
}

/** The approval date checked: a real calendar day, not in the future (a day's grace for time zones), not before 1990. */
export function checkRecDate(value: string, today = new Date()): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return "Enter the date on the approval letter.";
  const d = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) return "Enter the date on the approval letter.";
  if (value < "1990-01-01") return "Check the year of the approval date.";
  const limit = new Date(today.getTime() + 86_400_000).toISOString().slice(0, 10);
  if (value > limit) return "The approval date cannot be in the future.";
  return null;
}

/** One line for the mark, for example "REC approved on 3 March 2027, reference SOMREC-2027-114". */
export function recSummary(v: { rec_approved_on?: string | null; rec_reference?: string | null }): string | null {
  if (!v.rec_approved_on) return null;
  const date = new Date(`${v.rec_approved_on}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  return `REC approved on ${date}${v.rec_reference ? `, reference ${v.rec_reference}` : ""}`;
}
