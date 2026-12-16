// Rules for self-service account deletion (/account). Pure functions, so they are tested without a database.

/** The person's own subscription row, as ai_subscriptions holds it (only the fields the rules need). */
export type SubscriptionFacts = {
  status: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean | null;
  provider_subscription_id: string | null;
} | null;

export type DeletionFacts = {
  subscription: SubscriptionFacts;
  /** Names of teams this person owns. */
  ownedTeams: string[];
  /** Listed in app_admins now. */
  isAdmin: boolean;
  /** Named in the admin audit log, which is append-only, so their account cannot be removed from it here. */
  inAdminAudit: boolean;
};

/** A subscription the payment provider will charge again: active, still in its period, with renewal left on. */
export function renewsAutomatically(sub: SubscriptionFacts, now = new Date()): boolean {
  if (!sub || !sub.provider_subscription_id || sub.cancel_at_period_end === true) return false;
  if (sub.status !== "active" && sub.status !== "past_due") return false;
  return !sub.current_period_end || new Date(sub.current_period_end) > now;
}

/**
 * What must happen before this account can be deleted, in plain words. Empty when nothing stands in the way.
 * A renewing subscription would keep charging a card with no account behind it; a team would be left with no owner.
 */
export function deletionBlockers(f: DeletionFacts, now = new Date()): string[] {
  const out: string[] = [];
  if (f.isAdmin || f.inAdminAudit) out.push("This account has administrator history, so it is deleted by the support team. Write to us from the help page.");
  if (renewsAutomatically(f.subscription, now)) out.push("Your subscription still renews automatically. Turn off renewal on the Billing page first.");
  if (f.ownedTeams.length > 0) {
    const names = f.ownedTeams.map((n) => `“${n}”`).join(", ");
    out.push(`You own ${f.ownedTeams.length === 1 ? "the team" : "the teams"} ${names}. Delete ${f.ownedTeams.length === 1 ? "it" : "them"} from the Teams page first, or write to us to hand ${f.ownedTeams.length === 1 ? "it" : "them"} to someone else.`);
  }
  return out;
}

/** How recently a person who signs in only with Google must have signed in before deleting, in place of a password. */
export const RECENT_SIGN_IN_MS = 30 * 60 * 1000;

export function signedInRecently(lastSignInAt: string | null | undefined, now = new Date()): boolean {
  if (!lastSignInAt) return false;
  const t = new Date(lastSignInAt).getTime();
  return Number.isFinite(t) && now.getTime() - t <= RECENT_SIGN_IN_MS && t <= now.getTime() + 60_000;
}

/** The typed confirmation must be the account's email address (ignoring case and spaces around it). */
export const confirmationMatches = (typed: unknown, email: string | null | undefined): boolean =>
  typeof typed === "string" && !!email && typed.trim().toLowerCase() === email.trim().toLowerCase();
