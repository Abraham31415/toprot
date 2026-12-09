"use server";

import { revalidatePath } from "next/cache";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { createClient } from "@/lib/supabase/server";
import { fetchVerifiedWork, type WorkRef } from "@/lib/literature/search";
import { LiteratureError } from "@/lib/literature/types";
import { workToRef } from "@/lib/literature/convert";
import { refToRowFields, rowToRef, type RefRow } from "@/lib/refs/convert";
import { findDuplicates } from "@/lib/refs/dedupe";
import { requireProject } from "@/lib/collab/access";
import { designHint } from "@/lib/evidence/model";

export type SaveWorksResult = {
  error?: string;
  saved: number;
  skipped: { title: string; reason: string }[];
  failed: { title: string; reason: string }[];
  /** For each item, in order: the id of the reference it was saved as, or that the study already had; null if it failed or was not reached. */
  referenceIds?: (string | null)[];
  /** Rows added to the project's evidence table, when that was asked for. */
  addedToEvidence?: number;
  evidenceError?: string;
};

const MAX_BATCH = 25;

/**
 * Save literature results to a study. Each record is fetched again from its source by identifier, so what is
 * stored comes from a bibliographic source and not from the browser. Records already in the study are skipped.
 */
export async function saveWorksToStudy(studyId: string, items: (WorkRef & { title?: string })[], opts: { evidence?: boolean } = {}): Promise<SaveWorksResult> {
  const out: SaveWorksResult = { saved: 0, skipped: [], failed: [] };
  const profile = await getCurrentProfile();
  if (!profile) return { ...out, error: "Sign in to save references to a project." };
  const access = await requireProject(studyId, "write");
  if (!access.ok) return { ...out, error: access.error };
  if (!Array.isArray(items) || !items.length) return { ...out, error: "Select at least one record." };
  if (items.length > MAX_BATCH) return { ...out, error: `Save at most ${MAX_BATCH} records at a time.` };

  const ids: (string | null)[] = items.map(() => null);
  out.referenceIds = ids;
  const supabase = await createClient();
  const { data: existing, error: readError } = await supabase.from("study_references").select("*").eq("study_id", studyId).order("display_order");
  if (readError) return { ...out, error: readError.message };
  const have = (existing ?? []) as (RefRow & { display_order: number })[];
  const pool = have.map(rowToRef);
  // Reference ids parallel to pool, so a record that is already in the study can still be added to the evidence table.
  const poolIds: string[] = have.map((r) => r.id ?? "");
  const forEvidence = new Map<string, string>(); // reference id -> design hint
  let order = have.reduce((m, r) => Math.max(m, r.display_order ?? 0), -1) + 1;

  for (const [i, item] of items.entries()) {
    const label = (item.title ?? item.doi ?? item.pmid ?? item.openalexId ?? "record").slice(0, 140);
    let work;
    try {
      work = await fetchVerifiedWork({ doi: item.doi, pmid: item.pmid, openalexId: item.openalexId });
    } catch (e) {
      if (e instanceof LiteratureError && e.status === 429) { out.failed.push({ title: label, reason: e.message }); break; }
      out.failed.push({ title: label, reason: e instanceof LiteratureError ? e.message : "The source could not be reached." });
      continue;
    }
    if (!work) { out.failed.push({ title: label, reason: "No source returned this record, so it was not saved." }); continue; }
    const ref = workToRef(work);
    const dups = findDuplicates([...pool, ref]);
    const group = dups.find((g) => g.indexes.includes(pool.length));
    if (group) {
      out.skipped.push({ title: work.title, reason: "Already in this study." });
      const existingId = poolIds[group.indexes.find((x) => x !== pool.length) ?? -1];
      if (existingId) ids[i] = existingId;
      if (existingId && !forEvidence.has(existingId)) forEvidence.set(existingId, designHint(work.publicationTypes));
      continue;
    }
    const fields = refToRowFields(ref, work.source);
    const newId = crypto.randomUUID();
    const { error } = await supabase.from("study_references").insert({
      id: newId, study_id: studyId, ...fields,
      openalex_id: work.openalexId ?? null,
      is_open_access: work.openAccess ? work.openAccess.isOa : null,
      open_access_url: work.openAccess?.isOa ? work.openAccess.url ?? null : null,
      display_order: order++,
    });
    if (error) { out.failed.push({ title: work.title, reason: error.message }); continue; }
    pool.push(ref);
    poolIds.push(newId);
    ids[i] = newId;
    forEvidence.set(newId, designHint(work.publicationTypes));
    out.saved++;
  }
  if (out.saved) revalidatePath(`/studies/${studyId}/references`);
  if (opts.evidence && forEvidence.size) {
    const { data: rows, error: evError } = await supabase.from("study_evidence").select("reference_id, display_order").eq("study_id", studyId);
    if (evError) out.evidenceError = "The references were saved, but the evidence table could not be read.";
    else {
      const inTable = new Set((rows ?? []).map((r) => (r as { reference_id: string }).reference_id));
      let next = (rows ?? []).reduce((m, r) => Math.max(m, (r as { display_order: number }).display_order ?? 0), -1) + 1;
      const add = [...forEvidence].filter(([id]) => !inTable.has(id)).map(([id, hint]) => ({
        study_id: studyId, reference_id: id, cells: hint ? { design: hint } : {}, display_order: next++, updated_by: access.userId,
      }));
      if (add.length) {
        const { error } = await supabase.from("study_evidence").insert(add);
        if (error) out.evidenceError = "The references were saved, but they could not be added to the evidence table.";
        else { out.addedToEvidence = add.length; revalidatePath(`/studies/${studyId}/evidence`); }
      } else out.addedToEvidence = 0;
    }
  }
  return out;
}

