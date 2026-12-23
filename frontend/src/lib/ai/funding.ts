// Who pays for an AI request is decided from the project it is about (lib/ai/ledger.ts projectFundingTeam). Callers that take a project
// id from the browser pass it through this, so a malformed value is simply treated as "no project": the person's own credits.

export function projectIdOrNull(v: unknown): string | null {
  return typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ? v : null;
}
