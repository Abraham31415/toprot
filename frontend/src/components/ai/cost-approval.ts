import { COST_APPROVAL_COOKIE, COST_APPROVAL_MAX_AGE_S } from "@/lib/ai/cost-confirm";

// The browser half of "ask before a large AI request" (see lib/ai/cost-confirm.ts). Every AI feature starts its request from an
// AiButton, so the last one pressed is remembered. When the person agrees to the higher cost, the agreement is written to a
// short-lived cookie and that same button is pressed again, which resends the request exactly as it was. Any other press of an AI
// button clears the agreement, so it covers one request only.

/** A confirm older than this is not tied to the last button pressed: the person is asked to press it again themselves. */
const RECENT_MS = 30_000;

let last: { button: HTMLButtonElement; at: number } | null = null;
let carry = false;

function hasApproval(): boolean {
  return typeof document !== "undefined" && document.cookie.split("; ").some((c) => c.startsWith(`${COST_APPROVAL_COOKIE}=`) && c.length > COST_APPROVAL_COOKIE.length + 1);
}

export function clearCostApproval(): void {
  if (hasApproval()) document.cookie = `${COST_APPROVAL_COOKIE}=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/; SameSite=Lax`;
}

/** Called by AiButton on every press, before its own handler sends the request. */
export function noteAiButtonPress(button: HTMLButtonElement): void {
  last = { button, at: Date.now() };
  if (carry) carry = false; // this press is the resend the person just agreed to
  else clearCostApproval();
}

/** The button whose request the confirm just shown belongs to, if it was pressed moments ago. Read when the confirm appears. */
export function recentAiButton(now = Date.now()): HTMLButtonElement | null {
  return last && now - last.at <= RECENT_MS ? last.button : null;
}

/**
 * Records the person's agreement to spend up to `credits` on their next AI request and resends it by pressing `button` again.
 * Returns false when that is not possible (no button, or it is gone or disabled): the agreement stands for the next press, and
 * the caller asks the person to press the button again.
 */
export function approveAndResend(credits: number, button: HTMLButtonElement | null): boolean {
  const secure = typeof location !== "undefined" && location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${COST_APPROVAL_COOKIE}=${Math.ceil(credits)}; Max-Age=${COST_APPROVAL_MAX_AGE_S}; Path=/; SameSite=Lax${secure}`;
  carry = true;
  if (button && button.isConnected && !button.disabled) {
    button.click();
    return true;
  }
  return false;
}
