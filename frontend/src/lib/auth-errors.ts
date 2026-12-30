/** Turns what Supabase says into something a person can act on. Messages it does not recognise are passed through unchanged. */
export function friendlyAuthError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("already registered") || m.includes("already been registered") || m.includes("user already exists")) {
    return "An account with this email already exists. Log in instead, or reset your password if you have forgotten it.";
  }
  if (m.includes("invalid login credentials")) return "The email or password is not right. Check them and try again, or reset your password.";
  if (m.includes("email not confirmed")) return "Confirm your email first. Open the link we sent you, then log in.";
  if (m.includes("rate limit") || m.includes("too many")) return "Too many attempts. Please wait a few minutes and try again.";
  if (m.includes("password") && (m.includes("weak") || m.includes("least"))) return "Choose a stronger password of at least 8 characters.";
  if (m.includes("valid email") || m.includes("invalid email")) return "Enter a valid email address.";
  if (m.includes("fetch") || m.includes("network")) return "We could not reach the server. Check your connection and try again.";
  return message;
}

/** Messages for the ?error= values the callback route and the sign-in pages use. */
export function callbackError(code: string | undefined): string | null {
  if (code === "confirmation_failed") return "That link did not work. It may have expired or been used already. Log in, or request a new one.";
  if (code === "oauth_cancelled") return "Sign-in was cancelled. Try again, or log in another way.";
  if (code === "oauth_email_unverified") return "Microsoft has not confirmed this email address, so we sent you a confirmation link. Open it, then sign in again.";
  if (code === "oauth_failed") return "Sign-in did not finish just now. Try again, or log in another way.";
  if (code === "orcid_unlinked") return "No ToProt account has this ORCID iD yet. Log in or create an account below, and ToProt will offer to link your iD to it.";
  if (code === "orcid_email_exists") return "You already have a ToProt account with the email on your ORCID record. Log in below, and ToProt will offer to link your iD to it.";
  if (code === "orcid_existing") return "Log in to your ToProt account below, and ToProt will offer to link your ORCID iD to it.";
  if (code === "orcid_cancelled") return "ORCID sign-in was cancelled.";
  if (code === "orcid_error") return "ORCID could not sign you in just now. Try again, or log in another way.";
  return null;
}
