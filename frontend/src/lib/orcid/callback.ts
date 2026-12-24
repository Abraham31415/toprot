import { decodeState, type OrcidPurpose } from "./orcid";
import { safeNext } from "@/lib/collab/next-path";
import { completePath } from "./pending";

// One return address for both uses of ORCID's sign-in: linking an iD to the signed-in account (plan PR 31) and signing in to an
// account that already has that iD linked (plan PR 32). It lives under /auth so a signed-out visitor reaches it.

export type CallbackDeps = {
  currentUserId: () => Promise<string | null>;
  exchange: (code: string) => Promise<{ orcid: string }>;
  link: (userId: string, orcid: string) => Promise<"linked" | "taken" | "error">;
  /** The account with this iD linked, or null. */
  accountFor: (orcid: string) => Promise<string | null>;
  /** Starts a session for that account in this browser. */
  signIn: (userId: string) => Promise<boolean>;
  /**
   * Makes an account for an iD no account has: name (and email, when the ORCID record shows a verified public one) from ORCID.
   * "email_taken" when that email already has an account; null when it could not be made.
   */
  create?: (orcid: string) => Promise<{ userId: string; needsEmail: boolean } | "email_taken" | null>;
  /** Whether this account still has no email of its own (made with ORCID, email not added yet). */
  needsEmail?: (userId: string) => Promise<boolean>;
  /** Keeps an iD ORCID confirmed but no account has, so it can be linked once they log in or sign up (lib/orcid/pending.ts). */
  hold?: (orcid: string) => void;
};

export const CALLBACK_PATH = "/auth/orcid/callback";
/** Where an account made with ORCID adds its email. */
export const EMAIL_PATH = "/account/orcid/email";

/** Decides where to send the browser after ORCID replies. Returns a path on this site. */
export async function orcidCallback(params: URLSearchParams, cookie: string | undefined, deps: CallbackDeps): Promise<string> {
  const saved = decodeState(cookie);
  const purpose: OrcidPurpose = saved?.purpose ?? "link";
  const fail = (status: string) => (purpose === "signin" ? `/login?error=orcid_${status}` : `/account?orcid=${status}`);
  if (params.get("error")) return fail("cancelled");
  const code = params.get("code");
  if (!code || !saved || params.get("state") !== saved.state) return fail("error");
  let orcid: string;
  try { ({ orcid } = await deps.exchange(code)); } catch { return fail("error"); }

  if (saved.purpose === "link") {
    const userId = await deps.currentUserId();
    if (!userId) return "/login?next=/account";
    return `/account?orcid=${await deps.link(userId, orcid)}`;
  }

  const dest = safeNext(saved.next) ?? "/";
  let userId = await deps.accountFor(orcid);
  let made: Awaited<ReturnType<NonNullable<CallbackDeps["create"]>>> = null;
  if (!userId) {
    // Like Google: a researcher new to ToProt gets an account at once. If the email on their ORCID record already has an account,
    // or the account cannot be made, they log in instead and link the iD there.
    made = deps.create ? await deps.create(orcid) : null;
    if (!made || made === "email_taken") {
      deps.hold?.(orcid);
      return `/login?error=${made === "email_taken" ? "orcid_email_exists" : "orcid_unlinked"}&next=${encodeURIComponent(completePath(safeNext(saved.next)))}`;
    }
    userId = made.userId;
  }
  if (!(await deps.signIn(userId))) return "/login?error=orcid_error";
  const needsEmail = made ? made.needsEmail : !!(await deps.needsEmail?.(userId));
  const after = needsEmail ? (dest === "/" ? EMAIL_PATH : `${EMAIL_PATH}?next=${encodeURIComponent(dest)}`) : dest;
  // A new account chooses its account type first, as after Google, then adds its email.
  if (made) return `/onboarding?next=${encodeURIComponent(after === "/" ? "/dashboard" : after)}`;
  return after;
}
