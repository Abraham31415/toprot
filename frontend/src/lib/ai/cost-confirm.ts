// Large AI requests. When the preferred model's worst-case cost is above a feature's per-operation ceiling, ToProt stays on that
// model (no automatic downgrade) and asks the person first: "This is a large request: about N credits. Run it?". Their Run sets a
// short-lived cookie holding the most credits they agreed to, and the same request is sent again; runAiOperation reads it.
// Safe to import from client and server code.

/** Cookie holding the credits the person agreed to for their next large request. Read by runAiOperation, set by the confirm prompt. */
export const COST_APPROVAL_COOKIE = "toprot_ai_cost_ok";
/** Seconds the agreement lasts: long enough to resend the request, short enough not to carry over to a later one. */
export const COST_APPROVAL_MAX_AGE_S = 60;

/** Whole credits for a worst-case cost in micro-USD (1 credit = credit_value_micro_usd, $0.001 today), rounded up. */
export function creditsFor(microUsd: number, creditValueMicroUsd: number): number {
  const value = Number.isFinite(creditValueMicroUsd) && creditValueMicroUsd > 0 ? creditValueMicroUsd : 1000;
  return Math.max(1, Math.ceil(microUsd / value));
}

const fmt = (n: number) => n.toLocaleString("en-US");

export function confirmCostMessage(credits: number): string {
  return `This is a large request: about ${fmt(credits)} credits. Run it?`;
}

const MESSAGE_RE = /^This is a large request: about ([\d,]+) credits\. Run it\?$/;

/** The credits in a confirm-cost message, or null when the message is anything else. */
export function parseConfirmCostCredits(message: string | null | undefined): number | null {
  const m = message ? MESSAGE_RE.exec(message) : null;
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ""));
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** The credits in the approval cookie's value, or null when it is missing or malformed. */
export function parseCostApproval(value: string | null | undefined): number | null {
  if (!value || !/^\d{1,12}$/.test(value)) return null;
  const n = Number(value);
  return n > 0 ? n : null;
}
