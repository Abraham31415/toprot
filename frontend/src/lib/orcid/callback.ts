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
  /** Keeps an iD ORCID confirmed but no account has, so it can be linked once they log in or sign up (lib/orcid/pending.ts). */
  hold?: (orcid: string) => void;
};

export const CALLBACK_PATH = "/auth/orcid/callback";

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

  const userId = await deps.accountFor(orcid);
  if (!userId) {
    deps.hold?.(orcid);
    return `/login?error=orcid_unlinked&next=${encodeURIComponent(completePath(safeNext(saved.next)))}`;
  }
  if (!(await deps.signIn(userId))) return "/login?error=orcid_error";
  return safeNext(saved.next) ?? "/";
}
