"use server";

import { revalidatePath } from "next/cache";
import { existingForDedupe } from "@/lib/refs/existing";
import { getCurrentProfile, getSessionUser } from "@/lib/supabase/profile";
import { createClient } from "@/lib/supabase/server";
import { fetchVerifiedWorks, type WorkRef } from "@/lib/literature/search";
import { workToRef } from "@/lib/literature/convert";
import { refToRowFields } from "@/lib/refs/convert";
import { findDuplicates } from "@/lib/refs/dedupe";
import { isSourceCheckError, referenceSaveError } from "@/lib/refs/sources";
import { listWritableStudies, requireProject } from "@/lib/collab/access";
import { designHint } from "@/lib/evidence/model";
import { isUuid } from "@/lib/collab/roles";
import { normTitle } from "@/lib/refs/dedupe";
import { normalizeDoi } from "@/lib/refs/model";
import type { ProjectHave } from "@/lib/literature/explorer-state";
import { SOURCE_INFO, type LitSource } from "@/lib/literature/types";
import { cleanCollectionName } from "@/lib/refs/validate";
import { deleteSearch, logSearch, type SearchInput } from "@/app/studies/[id]/screening/actions";
import { createStudyRecord } from "@/lib/protocol/create-study";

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

/** Whether the visitor is signed in, and the projects they can save to. */
export async function getSaveTargets(): Promise<{ signedIn: boolean; studies: { id: string; title: string }[] }> {
  if (!(await getSessionUser())) return { signedIn: false, studies: [] };
  return { signedIn: true, studies: await listWritableStudies() };
}

/** Creates a project from the explorer, for someone who has none yet, so the selection can be saved to it straight away. */
export async function createProjectForSaving(title: string): Promise<{ id?: string; title?: string; error?: string }> {
  const profile = await getCurrentProfile();
  if (!profile) return { error: "Sign in to create a project." };
  const r = await createStudyRecord(await createClient(), profile.id, String(title ?? "").slice(0, 500));
  if (r.error !== undefined) return { error: r.error };
  revalidatePath("/dashboard");
  return { id: r.id, title: String(title).trim() };
}

/**
 * Save literature results to a study. Each record is fetched again from its source by identifier, so what is
 * stored comes from a bibliographic source and not from the browser. Records already in the study are skipped.
 */
export async function saveWorksToStudy(studyId: string, items: (WorkRef & { title?: string })[], opts: { evidence?: boolean; collectionId?: string | null } = {}): Promise<SaveWorksResult> {
  const out: SaveWorksResult = { saved: 0, skipped: [], failed: [] };
  const profile = await getCurrentProfile();
  if (!profile) return { ...out, error: "Sign in to save references to a project." };
  const access = await requireProject(studyId, "write");
  if (!access.ok) return { ...out, error: access.error };
  if (!Array.isArray(items) || !items.length) return { ...out, error: "Select at least one record." };
  if (items.length > MAX_BATCH) return { ...out, error: `Save at most ${MAX_BATCH} records at a time.` };
  const collectionId = opts.collectionId ?? null;
  if (collectionId !== null) {
    if (!isUuid(collectionId)) return { ...out, error: "Unknown collection." };
    const { data: col } = await access.supabase.from("reference_collections").select("id").eq("id", collectionId).eq("study_id", studyId).maybeSingle();
    if (!col) return { ...out, error: "That collection is not in this project. Reload the page and pick it again." };
  }

  const ids: (string | null)[] = items.map(() => null);
  out.referenceIds = ids;
  const supabase = await createClient();
  // Every reference in the project, page by page, so a large review is checked in full (a plain select stops at 1,000).
  const existing = await existingForDedupe(supabase, studyId);
  if (existing.error) return { ...out, error: existing.error };
  const pool = existing.refs;
  // Reference ids parallel to pool, so a record that is already in the study can still be added to the evidence table.
  const poolIds: string[] = existing.ids;
  const forEvidence = new Map<string, string>(); // reference id -> design hint
  let order = existing.nextOrder;

  // All records are fetched again from their sources first, in batches, then saved one by one.
  const str = (v: unknown) => (typeof v === "string" ? v : undefined);
  let verified;
  try {
    verified = await fetchVerifiedWorks(items.map((item) => ({
      doi: str(item.doi), pmid: str(item.pmid), openalexId: str(item.openalexId), epmcId: str(item.epmcId), s2Id: str(item.s2Id),
      source: typeof item.source === "string" && item.source in SOURCE_INFO ? (item.source as LitSource) : undefined,
    })));
  } catch {
    return { ...out, error: "The sources could not be reached. Try again." };
  }

  for (const [i, item] of items.entries()) {
    const label = String(item.title ?? item.doi ?? item.pmid ?? item.openalexId ?? "record").slice(0, 140);
    const { work, error: lookupError } = verified[i];
    if (lookupError) {
      out.failed.push({ title: label, reason: lookupError.message });
      // A rate limit stops the batch: the rest were not reached.
      if (lookupError.status === 429) break;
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
    const row = {
      id: newId, study_id: studyId, ...fields,
      openalex_id: work.openalexId ?? null,
      is_open_access: work.openAccess ? work.openAccess.isOa : null,
      open_access_url: work.openAccess?.isOa ? work.openAccess.url ?? null : null,
      collection_id: collectionId,
      display_order: order++,
    };
    let { error } = await supabase.from("study_references").insert(row);
    // Before the source-list SQL has been run, Europe PMC and Semantic Scholar records are saved as "import" rather than lost.
    if (isSourceCheckError(error)) ({ error } = await supabase.from("study_references").insert({ ...row, source: "import" }));
    if (error) { out.failed.push({ title: work.title, reason: referenceSaveError(error) }); continue; }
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

export type SendStart = {
  error?: string;
  collectionId?: string;
  collectionName?: string;
  /**
   * Which references Screening screens: all of the project's ("all"), or chosen collections, to which the new collection was
   * added ("collections").
   */
  reviewSet?: "all" | "collections";
};

/**
 * The first step of sending a whole search to Screening: a new collection named after the search (a number is added when
 * the name is taken) and one search-log entry per database. If any entry cannot be logged, what was made is removed again,
 * so a send never leaves a half-logged search. The records are then saved into the collection with saveWorksToStudy.
 * When Screening screens chosen collections, the new collection joins them; when it screens all references, it is in already.
 */
export async function startSearchSend(studyId: string, input: { name: string; entries: SearchInput[]; otherMethods?: boolean }): Promise<SendStart> {
  if (!isUuid(studyId)) return { error: "Choose a project." };
  const profile = await getCurrentProfile();
  if (!profile) return { error: "Sign in to send a search to a project." };
  const access = await requireProject(studyId, "write");
  if (!access.ok) return { error: access.error };
  const base = cleanCollectionName(input?.name);
  if (!base) return { error: "A collection name must be 1 to 80 characters." };
  const entries = Array.isArray(input.entries) ? input.entries : [];
  if (!entries.length || entries.length > 5) return { error: "Log between 1 and 5 searches." };

  const { data: chosen, error: setError } = await access.supabase.from("reference_collections").select("id").eq("study_id", studyId).eq("in_review", true).limit(1);
  if (setError) return { error: "Could not read which collections Screening screens. Try again." };
  const inReview = (chosen ?? []).length > 0;
  // A citation search finds records by another method than a database search, so its collection goes in PRISMA's second column.
  const other = input.otherMethods === true;

  let collectionId = "", collectionName = "";
  for (let n = 1; n <= 9 && !collectionId; n++) {
    const suffix = n === 1 ? "" : ` (${n})`;
    const name = base.slice(0, 80 - suffix.length).trimEnd() + suffix;
    let { data, error } = await access.supabase.from("reference_collections").insert({ study_id: studyId, name, in_review: inReview, ...(other ? { other_methods: true } : {}) }).select("id").single();
    // Before 20270318090000_review_study_reports.sql collections have no other_methods column: make it without, as before.
    if (error && other && /other_methods/.test(error.message ?? "")) ({ data, error } = await access.supabase.from("reference_collections").insert({ study_id: studyId, name, in_review: inReview }).select("id").single());
    if (!error && data) { collectionId = (data as { id: string }).id; collectionName = name; }
    else if (!/duplicate|unique/i.test(error?.message ?? "")) return { error: "Could not create the collection. Try again." };
  }
  if (!collectionId) return { error: "A collection with that name already exists. Rename it and try again." };

  const logged: string[] = [];
  for (const e of entries) {
    // The notes name the collection; it may have been given a number to keep its name unique.
    const note = String(e?.note ?? "").split(`"${base}"`).join(`"${collectionName}"`);
    const r = await logSearch(studyId, { ...e, kind: other || e?.kind === "other" ? "other" : "database", note });
    if (r.ok) { logged.push(r.id); continue; }
    for (const id of logged) await deleteSearch(studyId, id);
    await access.supabase.from("reference_collections").delete().eq("id", collectionId).eq("study_id", studyId);
    return { error: r.error };
  }
  revalidatePath(`/studies/${studyId}/references`);
  revalidatePath(`/studies/${studyId}/screening`);
  return { collectionId, collectionName, reviewSet: inReview ? "collections" : "all" };
}

/**
 * Adds a send's duplicates to the review's "Duplicates removed" count, so records identified minus records removed still
 * equals the review set. Only when the send's collection is in the review set: Screening screens all of the project's
 * references, or chosen collections that include this one. Otherwise the count is left for the researcher to enter if they
 * add the collection.
 */
export async function countSendDuplicates(studyId: string, collectionId: string, n: number): Promise<{ counted: boolean; error?: string }> {
  if (!isUuid(studyId) || !isUuid(collectionId) || !Number.isInteger(n) || n < 0 || n > 1_000_000) return { counted: false, error: "Invalid request." };
  const access = await requireProject(studyId, "write");
  if (!access.ok) return { counted: false, error: access.error };
  const { data: col } = await access.supabase.from("reference_collections").select("id, in_review").eq("id", collectionId).eq("study_id", studyId).maybeSingle();
  if (!col) return { counted: false, error: "That collection is not in this project." };
  if (!col.in_review) {
    const { data: chosen, error: setError } = await access.supabase.from("reference_collections").select("id").eq("study_id", studyId).eq("in_review", true).limit(1);
    if (setError) return { counted: false, error: "Could not read the review settings." };
    if ((chosen ?? []).length) return { counted: false };
  }
  if (!n) return { counted: true };
  const { data: settings, error: readError } = await access.supabase.from("study_review_settings").select("duplicates_removed").eq("study_id", studyId).maybeSingle();
  if (readError) return { counted: false, error: "Could not read the review settings." };
  const { error } = await access.supabase.from("study_review_settings").upsert(
    { study_id: studyId, duplicates_removed: ((settings?.duplicates_removed as number | undefined) ?? 0) + n, updated_by: access.userId, updated_at: new Date().toISOString() },
    { onConflict: "study_id" },
  );
  if (error) return { counted: false, error: "Could not update the duplicates removed. Enter them in Screening." };
  revalidatePath(`/studies/${studyId}/screening`);
  return { counted: true };
}

export type LiteratureContext = {
  collections: { id: string; name: string }[];
  /** The collections the project's review screens. Empty when it screens all of the project's references. */
  reviewCollectionIds: string[];
  /** What is already in the project, to mark matching results: identifiers and the normalised title with its year. */
  have: ProjectHave[];
};

/** The chosen project's collections and what it already holds, for the explorer. Empty when the user cannot read it. */
export async function getLiteratureContext(studyId: string): Promise<LiteratureContext> {
  const empty: LiteratureContext = { collections: [], reviewCollectionIds: [], have: [] };
  if (!isUuid(studyId)) return empty;
  const access = await requireProject(studyId, "read");
  if (!access.ok) return empty;
  const [cols, refs] = await Promise.all([
    access.supabase.from("reference_collections").select("id, name, in_review").eq("study_id", studyId).order("name"),
    access.supabase.from("study_references").select("doi, pmid, title, year").eq("study_id", studyId).limit(5000),
  ]);
  return {
    collections: ((cols.data ?? []) as { id: string; name: string }[]).map((c) => ({ id: c.id, name: c.name })),
    reviewCollectionIds: ((cols.data ?? []) as { id: string; in_review: boolean }[]).filter((c) => c.in_review).map((c) => c.id),
    have: ((refs.data ?? []) as { doi: string | null; pmid: string | null; title: string | null; year: number | null }[]).map((r) => ({
      doi: normalizeDoi(r.doi) ?? null, pmid: r.pmid ?? null, t: normTitle(r.title ?? ""), y: r.year ?? null,
    })),
  };
}
