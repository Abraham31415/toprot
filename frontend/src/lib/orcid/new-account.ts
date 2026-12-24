import type { SupabaseClient } from "@supabase/supabase-js";
import { placeholderEmail } from "@/lib/auth/no-email";
import { linkOrcid } from "./link";
import { fetchPublicRecord, parsePerson, publicVerifiedEmail } from "./public";

/**
 * An account for a researcher who signed in with ORCID and has no ToProt account yet, as Continue with Google makes one. The name
 * comes from their public ORCID record (or ORCID's sign-in reply). Their email is used when the record shows one that ORCID verified;
 * otherwise the account has no email until they add it. The iD is linked at once, so the next ORCID sign-in finds the account.
 */
export async function createOrcidAccount(
  admin: SupabaseClient, orcid: string, nameFromSignIn: string | null,
  read: (orcid: string) => Promise<unknown | null> = fetchPublicRecord,
): Promise<{ userId: string; needsEmail: boolean } | "email_taken" | null> {
  let name = nameFromSignIn, email: string | null = null;
  try {
    const record = await read(orcid);
    if (record) { name = parsePerson(orcid, record).name ?? name; email = publicVerifiedEmail(record); }
  } catch { /* ORCID unreachable: carry on with the name from the sign-in and no email */ }
  const { data, error } = await admin.auth.admin.createUser({
    email: email ?? placeholderEmail(orcid), email_confirm: true,
    user_metadata: { full_name: name ?? "", orcid_signup: true },
  });
  if (error || !data.user) return email && /already|registered|exists/i.test(error?.message ?? "") ? "email_taken" : null;
  if ((await linkOrcid(admin, data.user.id, orcid)) !== "linked") {
    await admin.auth.admin.deleteUser(data.user.id);
    return null;
  }
  return { userId: data.user.id, needsEmail: !email };
}
