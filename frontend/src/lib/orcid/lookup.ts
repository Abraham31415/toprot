"use server";

import { getSessionUser } from "@/lib/supabase/profile";
import { checkRateLimit } from "@/lib/rate-limit";
import { normalizeOrcid } from "./orcid";
import { fetchPublicRecord, parsePerson, type PublicPerson } from "./public";

/** A person's public name and current employer from orcid.org, for title pages and author lists. Signed-in users only. */
export async function lookupOrcidPerson(input: string): Promise<{ person?: PublicPerson; error?: string }> {
  const user = await getSessionUser();
  if (!user) return { error: "Sign in to continue." };
  const orcid = normalizeOrcid(String(input ?? ""));
  if (!orcid) return { error: "That is not a valid ORCID iD. It looks like 0000-0002-1825-0097." };
  if (!checkRateLimit(`orcid-lookup:${user.id}`, { limit: 40, windowMs: 600_000 }).ok) return { error: "Too many ORCID look-ups. Try again in a few minutes." };
  try {
    const record = await fetchPublicRecord(orcid);
    if (!record) return { error: "ORCID has no record for that iD." };
    return { person: parsePerson(orcid, record) };
  } catch {
    return { error: "ORCID could not be reached just now. Try again." };
  }
}
