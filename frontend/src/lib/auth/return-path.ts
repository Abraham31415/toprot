import { carriesQuestion } from "@/lib/assistant/free-question";
import { safeNext } from "@/lib/collab/next-path";
import { carriesTitle } from "@/lib/protocol/start-title";

// Where to go after signing in with Google or confirming a new account's email.
//
// The return path travels in a short-lived cookie, not in the callback address. Supabase only sends people back to addresses on its
// Redirect URLs list, and an address with "?next=..." may not be on it; the plain /auth/callback always is.
//
// A confirmation email is often opened somewhere else, where there is no cookie. So a path that carries something the person typed on a
// public page is also saved on the new account and read back when they confirm (app/auth/actions.ts). Any other path goes home there.
export const RETURN_COOKIE = "tp_next";
export const RETURN_COOKIE_OPTIONS = { httpOnly: true, sameSite: "lax" as const, secure: true, path: "/", maxAge: 60 * 60 };

/** The key in the new account's own metadata. */
export const SAVED_RETURN_KEY = "return_to";

/** A path worth saving on the account: one that carries a study title or a question, otherwise null. */
export function typedReturnPath(value: unknown): string | null {
  const path = safeNext(value);
  return carriesTitle(path) || carriesQuestion(path) ? path : null;
}
