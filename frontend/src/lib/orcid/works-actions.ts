"use server";

import { getCurrentProfile } from "@/lib/supabase/profile";
import { checkRateLimit } from "@/lib/rate-limit";
import { isUuid } from "@/lib/collab/roles";
import { normalizeDoi } from "@/lib/refs/model";
import { normalizeOrcid } from "./orcid";
import { fetchPublicRecord, parsePerson, parseWorks, type PublicWork } from "./public";

/** Most works added to a project in one go (the literature save takes 25 at a time). */
const BATCH = 25;
/** Most works added in one request; more are refused with a message rather than dropped. */
const MAX_WORKS = 100;

/**
 * A researcher's own public works from orcid.org: their linked iD, or one they type (public data, read without signing in to ORCID).
 * Only what they made public on ORCID is listed.
 */
export async function loadOrcidWorks(input?: string): Promise<{ orcid?: string; name?: string | null; works?: PublicWork[]; error?: string }> {
  const profile = await getCurrentProfile();
  if (!profile) return { error: "Sign in to continue." };
  const typed = input?.trim() ? normalizeOrcid(input) : null;
  if (input?.trim() && !typed) return { error: "That is not a valid ORCID iD. It looks like 0000-0002-1825-0097." };
  const orcid = typed ?? profile.orcid_id ?? null;
  if (!orcid) return { error: "Type your ORCID iD." };
  if (!checkRateLimit(`orcid-works:${profile.id}`, { limit: 20, windowMs: 600_000 }).ok) return { error: "Too many ORCID look-ups. Try again in a few minutes." };
  try {
    const record = await fetchPublicRecord(orcid);
    if (!record) return { error: "ORCID has no record for that iD." };
    return { orcid, name: parsePerson(orcid, record).name, works: parseWorks(record) };
  } catch {
    return { error: "ORCID could not be reached just now. Try again." };
  }
}

/**
 * Adds the ticked works to a project's references. Only each work's DOI or PubMed ID is taken from the browser; the record is fetched
 * again from Crossref, OpenAlex or PubMed, and works the project already holds are skipped, as with saving from Literature Explorer.
 */
export async function addOrcidWorksToProject(studyId: string, ids: { doi?: string | null; pmid?: string | null }[]): Promise<{ saved?: number; skipped?: number; failed?: number; error?: string }> {
  if (!isUuid(studyId)) return { error: "Choose a project." };
  const items = (Array.isArray(ids) ? ids : []).flatMap((x): ({ doi: string } | { pmid: string })[] => {
    const doi = normalizeDoi(typeof x?.doi === "string" ? x.doi : "");
    const pmid = typeof x?.pmid === "string" && /^\d{1,9}$/.test(x.pmid) ? x.pmid : null;
    return doi ? [{ doi }] : pmid ? [{ pmid }] : [];
  });
  if (!items.length) return { error: "Tick at least one work that has a DOI or PubMed ID." };
  if (items.length > MAX_WORKS) return { error: `Add at most ${MAX_WORKS} works at a time (${items.length} are ticked). Untick some and add the rest in a second go.` };
  const { saveWorksToStudy } = await import("@/app/literature/actions");
  let saved = 0, skipped = 0, failed = 0;
  for (let i = 0; i < items.length; i += BATCH) {
    const r = await saveWorksToStudy(studyId, items.slice(i, i + BATCH) as Parameters<typeof saveWorksToStudy>[1]);
    if (r.error) return saved ? { saved, skipped, failed, error: r.error } : { error: r.error };
    saved += r.saved; skipped += r.skipped.length; failed += r.failed.length;
  }
  return { saved, skipped, failed };
}
