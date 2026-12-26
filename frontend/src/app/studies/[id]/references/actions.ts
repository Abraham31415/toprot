"use server";

import { requireProject } from "@/lib/collab/access";
import { isSourceCheckError, referenceSaveError } from "@/lib/refs/sources";

import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { existingForDedupe, nextDisplayOrder } from "@/lib/refs/existing";
import { formatInitials, type ReferenceMetadata } from "@/lib/protocol/references";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { refToRowFields, rowToRef, type RefRow } from "@/lib/refs/convert";
import { findDuplicates, mergeInto } from "@/lib/refs/dedupe";
import { normalizeDoi, sanitizeRef, type Ref } from "@/lib/refs/model";
import { cleanCollectionName, cleanPatch, cleanTags, isUuid } from "@/lib/refs/validate";
import { repointCitations, type Doc } from "@/lib/writing/doc";
import { cleanAccepted, proposalFor, sameWork, type IdRow, type Proposal } from "@/lib/refs/identifiers";

export type LookupResult = { found: true; metadata: ReferenceMetadata } | { found: false; error?: string };

function looksLikeDoi(query: string): string | null {
  const cleaned = query.trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, "");
  return /^10\.\d{4,9}\/\S+$/.test(cleaned) ? cleaned : null;
}

function looksLikePmid(query: string): string | null {
  const cleaned = query.trim().replace(/^pmid:?\s*/i, "");
  return /^\d{4,9}$/.test(cleaned) ? cleaned : null;
}

type CrossRefAuthor = { given?: string; family?: string };
type CrossRefMessage = {
  title?: string[];
  author?: CrossRefAuthor[];
  "container-title"?: string[];
  volume?: string;
  issue?: string;
  page?: string;
  published?: { "date-parts"?: number[][] };
  "published-print"?: { "date-parts"?: number[][] };
  "published-online"?: { "date-parts"?: number[][] };
};

async function lookupCrossRef(doi: string): Promise<ReferenceMetadata | null> {
  const res = await fetch(`https://api.crossref.org/works/${encodeURIComponent(doi)}`, {
    headers: { "User-Agent": "ToProt/1.0 (https://www.toprot.org)" },
    cache: "no-store",
  });
  if (!res.ok) return null;
  const data: { message?: CrossRefMessage } = await res.json();
  const msg = data.message;
  if (!msg) return null;

  const authors = (msg.author ?? [])
    .map((a) => {
      const surname = a.family ?? "";
      const initials = a.given ? formatInitials(a.given) : "";
      return [surname, initials].filter(Boolean).join(" ");
    })
    .filter((a) => a.trim());

  const dateParts =
    msg["published-print"]?.["date-parts"]?.[0] ??
    msg["published-online"]?.["date-parts"]?.[0] ??
    msg.published?.["date-parts"]?.[0];

  const title = msg.title?.[0];
  if (!title) return null;

  return {
    identifier_type: "doi",
    doi,
    pmid: null,
    authors,
    title,
    journal: msg["container-title"]?.[0] ?? null,
    year: dateParts?.[0] ?? null,
    volume: msg.volume ?? null,
    issue: msg.issue ?? null,
    pages: msg.page ?? null,
  };
}

type PubMedSummaryDoc = {
  error?: string;
  title?: string;
  fulljournalname?: string;
  source?: string;
  pubdate?: string;
  volume?: string;
  issue?: string;
  pages?: string;
  authors?: { name?: string }[];
};

async function pubmedEsummary(pmid: string): Promise<ReferenceMetadata | null> {
  const res = await fetch(
    `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&id=${encodeURIComponent(pmid)}&retmode=json&tool=toprot`,
    { cache: "no-store" },
  );
  if (!res.ok) return null;
  const data: { result?: Record<string, PubMedSummaryDoc> } = await res.json();
  const doc = data.result?.[pmid];
  if (!doc || doc.error || !doc.title) return null;

  const authors = (doc.authors ?? []).map((a) => a.name).filter((n): n is string => !!n);
  const yearMatch = /\d{4}/.exec(doc.pubdate ?? "");

  return {
    identifier_type: "pmid",
    doi: null,
    pmid,
    authors,
    title: doc.title,
    journal: doc.fulljournalname ?? doc.source ?? null,
    year: yearMatch ? parseInt(yearMatch[0], 10) : null,
    volume: doc.volume || null,
    issue: doc.issue || null,
    pages: doc.pages || null,
  };
}

async function pubmedSearchByTitle(title: string): Promise<string | null> {
  const res = await fetch(
    `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&retmax=1&term=${encodeURIComponent(title)}&tool=toprot`,
    { cache: "no-store" },
  );
  if (!res.ok) return null;
  const data: { esearchresult?: { idlist?: string[] } } = await res.json();
  return data.esearchresult?.idlist?.[0] ?? null;
}

/**
 * Absolute rule: metadata only ever comes from CrossRef or PubMed. If the identifier
 * doesn't resolve to a real record, this returns { found: false } -- never a guessed
 * or model-generated citation.
 */
export async function lookupReference(query: string): Promise<LookupResult> {
  const trimmed = query.trim();
  if (!trimmed) return { found: false, error: "Enter a DOI, PMID, or title." };

  try {
    const doi = looksLikeDoi(trimmed);
    if (doi) {
      const metadata = await lookupCrossRef(doi);
      return metadata ? { found: true, metadata } : { found: false };
    }

    const pmid = looksLikePmid(trimmed);
    if (pmid) {
      const metadata = await pubmedEsummary(pmid);
      return metadata ? { found: true, metadata } : { found: false };
    }

    const foundPmid = await pubmedSearchByTitle(trimmed);
    if (!foundPmid) return { found: false };
    const metadata = await pubmedEsummary(foundPmid);
    return metadata ? { found: true, metadata } : { found: false };
  } catch (err) {
    return { found: false, error: `Lookup failed: ${(err as Error).message}` };
  }
}

export type SaveResult = { error?: string };

export async function addReference(studyId: string, metadata: ReferenceMetadata): Promise<SaveResult> {
  const supabase = await createClient();

  const { count } = await supabase
    .from("study_references")
    .select("id", { count: "exact", head: true })
    .eq("study_id", studyId);

  const { error } = await supabase.from("study_references").insert({
    study_id: studyId,
    identifier_type: metadata.identifier_type,
    source: metadata.identifier_type === "doi" ? "crossref" : metadata.identifier_type === "pmid" ? "pubmed" : "manual",
    doi: metadata.doi,
    pmid: metadata.pmid,
    authors: metadata.authors,
    title: metadata.title,
    journal: metadata.journal,
    year: metadata.year,
    volume: metadata.volume,
    issue: metadata.issue,
    pages: metadata.pages,
    display_order: count ?? 0,
  });

  if (error) return { error: referenceSaveError(error) };
  revalidatePath(`/studies/${studyId}/references`);
  return {};
}

export async function deleteReference(studyId: string, referenceId: string): Promise<SaveResult> {
  const supabase = await createClient();
  const { error } = await supabase.from("study_references").delete().eq("id", referenceId);
  if (error) return { error: error.message };
  revalidatePath(`/studies/${studyId}/references`);
  return {};
}


// ---- Reference manager v2 -------------------------------------------------------------------------------------------
// Every write below goes through row-level security (owners and editors can write) and validates its input first.

type Writer = { supabase: Awaited<ReturnType<typeof createClient>>; profileId: string };

async function writer(studyId?: string): Promise<Writer | { error: string }> {
  // Permission comes from the project role (owner or editor), never from the profile label.
  if (studyId) {
    const a = await requireProject(studyId, "write");
    return a.ok ? { supabase: a.supabase, profileId: a.userId } : { error: a.error };
  }
  const profile = await getCurrentProfile();
  if (!profile) return { error: "Sign in to change references." };
  return { supabase: await createClient(), profileId: profile.id };
}

const touched = (studyId: string) => revalidatePath(`/studies/${studyId}/references`);

export type ImportItem = { ref: Ref; tags?: string[]; folder?: string };
export type ImportResult = { error?: string; saved: number; skipped: number; invalid: number; collections?: number };

/** True when a write failed only because the ISBN/edition columns are not in the database yet (SQL 20270309 not run). */
function missingIsbnColumns(error: { message?: string; code?: string } | null): boolean {
  return !!error && (error.code === "PGRST204" || error.code === "42703") && /\b(isbn|edition)\b/i.test(error.message ?? "");
}
const withoutIsbn = <T extends Record<string, unknown>>(row: T) => { const { isbn: _i, edition: _e, ...rest } = row; void _i; void _e; return rest; };

/**
 * Add references from a file the user imported (RIS, BibTeX, EndNote XML) or from their own Zotero library. The source is
 * recorded as 'import' or 'zotero' so it is always clear these were supplied by the user, not looked up. Duplicates of
 * references already in the study, and repeats within the batch, are skipped.
 * With useFolders, each reference goes into the collection named after the folder the file gave for it (made if missing,
 * matched by name ignoring case); references the file gives no folder for go into collectionId.
 * Records from a ClinicalTrials.gov search in Screening are saved as 'clinicaltrials', or as 'import' while the database does not
 * know that source yet (20270322090000_reference_source_clinicaltrials.sql not run).
 */
export async function importReferences(studyId: string, items: ImportItem[], source: "import" | "zotero" | "manual" | "clinicaltrials", collectionId?: string | null, opts: { useFolders?: boolean; checked?: boolean } = {}): Promise<ImportResult> {
  const out: ImportResult = { saved: 0, skipped: 0, invalid: 0 };
  const w = await writer(studyId);
  if ("error" in w) return { ...out, error: w.error };
  if (!Array.isArray(items) || !items.length) return { ...out, error: "There is nothing to import." };
  if (items.length > 500) return { ...out, error: "Import at most 500 references at a time." };
  if (collectionId != null && !isUuid(collectionId)) return { ...out, error: "Unknown collection." };

  // A large import to Screening is checked for duplicates in the browser, against the whole review set and the whole file at once
  // (checked), so each part is not checked again here: only the next free place in the list is read.
  let pool: Ref[] = [];
  let order: number;
  if (opts.checked) {
    const next = await nextDisplayOrder(w.supabase, studyId);
    if (next.error) return { ...out, error: next.error };
    order = next.order;
  } else {
    const existing = await existingForDedupe(w.supabase, studyId);
    if (existing.error) return { ...out, error: existing.error };
    pool = existing.refs;
    order = existing.nextOrder;
  }
  const batch: Record<string, unknown>[] = [];

  const candidates: { ref: Ref; tags: string[]; folder: string | null }[] = [];
  for (const it of items) {
    const ref = sanitizeRef({ ...it.ref, authors: Array.isArray(it.ref?.authors) ? it.ref.authors.slice(0, 100) : [] });
    if (!ref.title || ref.title.length > 500) { out.invalid++; continue; }
    candidates.push({ ref, tags: cleanTags(it.tags ?? []), folder: opts.useFolders ? cleanCollectionName(it.folder) : null });
  }
  // One duplicate check for the whole batch. In each group the earliest reference is kept, so a candidate is a duplicate
  // when it matches something already in the study or something earlier in the file.
  const dupes = new Set<number>();
  if (!opts.checked) for (const g of findDuplicates([...pool, ...candidates.map((c) => c.ref)])) for (const i of g.indexes) if (i >= pool.length && i !== g.indexes[0]) dupes.add(i - pool.length);

  // The file's folders as collections: reuse one with the same name, make the rest (at most 50 per import).
  const folderIds = new Map<string, string>();
  const wanted = [...new Set(candidates.filter((c, i) => c.folder && !dupes.has(i)).map((c) => c.folder as string))];
  if (wanted.length) {
    const { data: cols, error } = await w.supabase.from("reference_collections").select("id, name").eq("study_id", studyId);
    if (error) return { ...out, error: error.message };
    const byName = new Map((cols ?? []).map((c) => [(c.name as string).toLowerCase(), c.id as string]));
    const missing = wanted.filter((n) => !byName.has(n.toLowerCase())).slice(0, 50);
    if (missing.length) {
      const { data: made, error: makeError } = await w.supabase.from("reference_collections").insert(missing.map((name) => ({ study_id: studyId, name }))).select("id, name");
      if (makeError) return { ...out, error: makeError.message };
      for (const c of made ?? []) byName.set((c.name as string).toLowerCase(), c.id as string);
      out.collections = (made ?? []).length;
    }
    for (const n of wanted) { const id = byName.get(n.toLowerCase()); if (id) folderIds.set(n, id); }
  }

  candidates.forEach((c, i) => {
    if (dupes.has(i)) { out.skipped++; return; }
    const fields = refToRowFields({ ...c.ref, abstract: c.ref.abstract?.slice(0, 20000), notes: c.ref.notes?.slice(0, 5000), keywords: (c.ref.keywords ?? []).slice(0, 50) }, source);
    batch.push({ study_id: studyId, ...fields, tags: c.tags, collection_id: (c.folder && folderIds.get(c.folder)) || collectionId || null, display_order: order++ });
  });
  for (let i = 0; i < batch.length; i += 100) {
    const part = batch.slice(i, i + 100);
    let rows = part;
    let { error } = await w.supabase.from("study_references").insert(rows);
    if (missingIsbnColumns(error)) ({ error } = await w.supabase.from("study_references").insert(rows = rows.map(withoutIsbn)));
    if (isSourceCheckError(error) && source === "clinicaltrials") ({ error } = await w.supabase.from("study_references").insert(rows.map((r) => ({ ...r, source: "import" }))));
    if (error) return { ...out, error: referenceSaveError(error) };
    out.saved += part.length;
  }
  if (out.saved || out.collections) touched(studyId);
  return out;
}

export async function updateReference(studyId: string, referenceId: string, patch: unknown): Promise<SaveResult> {
  const w = await writer(studyId);
  if ("error" in w) return { error: w.error };
  if (!isUuid(referenceId)) return { error: "Unknown reference." };
  const c = cleanPatch(patch);
  if (!c.ok) return { error: c.error };
  let { error } = await w.supabase.from("study_references").update(c.fields).eq("id", referenceId).eq("study_id", studyId);
  if (missingIsbnColumns(error) && Object.keys(withoutIsbn(c.fields)).length) ({ error } = await w.supabase.from("study_references").update(withoutIsbn(c.fields)).eq("id", referenceId).eq("study_id", studyId));
  if (error) return { error: referenceSaveError(error) };
  touched(studyId);
  return {};
}

export async function deleteReferences(studyId: string, ids: string[]): Promise<SaveResult & { deleted?: number }> {
  const w = await writer(studyId);
  if ("error" in w) return { error: w.error };
  if (!Array.isArray(ids) || !ids.length || ids.length > 200 || !ids.every(isUuid)) return { error: "Choose between 1 and 200 references." };
  const { error, count } = await w.supabase.from("study_references").delete({ count: "exact" }).in("id", ids).eq("study_id", studyId);
  if (error) return { error: error.message };
  touched(studyId);
  return { deleted: count ?? ids.length };
}

export async function createCollection(studyId: string, name: string): Promise<SaveResult & { id?: string }> {
  const w = await writer(studyId);
  if ("error" in w) return { error: w.error };
  const n = cleanCollectionName(name);
  if (!n) return { error: "A collection name must be 1 to 80 characters." };
  const { data, error } = await w.supabase.from("reference_collections").insert({ study_id: studyId, name: n }).select("id").single();
  if (error) return { error: /duplicate|unique/i.test(error.message) ? "A collection with that name already exists." : error.message };
  touched(studyId);
  return { id: (data as { id: string }).id };
}

export async function renameCollection(studyId: string, collectionId: string, name: string): Promise<SaveResult> {
  const w = await writer(studyId);
  if ("error" in w) return { error: w.error };
  const n = cleanCollectionName(name);
  if (!n || !isUuid(collectionId)) return { error: "A collection name must be 1 to 80 characters." };
  const { error } = await w.supabase.from("reference_collections").update({ name: n }).eq("id", collectionId).eq("study_id", studyId);
  if (error) return { error: /duplicate|unique/i.test(error.message) ? "A collection with that name already exists." : error.message };
  touched(studyId);
  return {};
}

/** Deleting a collection keeps its references; they become unfiled. */
export async function deleteCollection(studyId: string, collectionId: string): Promise<SaveResult> {
  const w = await writer(studyId);
  if ("error" in w) return { error: w.error };
  if (!isUuid(collectionId)) return { error: "Unknown collection." };
  const { error } = await w.supabase.from("reference_collections").delete().eq("id", collectionId).eq("study_id", studyId);
  if (error) return { error: error.message };
  touched(studyId);
  return {};
}

export async function assignCollection(studyId: string, ids: string[], collectionId: string | null): Promise<SaveResult> {
  const w = await writer(studyId);
  if ("error" in w) return { error: w.error };
  if (!Array.isArray(ids) || !ids.length || ids.length > 200 || !ids.every(isUuid)) return { error: "Choose between 1 and 200 references." };
  if (collectionId !== null && !isUuid(collectionId)) return { error: "Unknown collection." };
  const { error } = await w.supabase.from("study_references").update({ collection_id: collectionId, updated_at: new Date().toISOString() }).in("id", ids).eq("study_id", studyId);
  if (error) return { error: error.message };
  touched(studyId);
  return {};
}

/** Add tags to several references at once, keeping the tags they already have. */
export async function addTagsToReferences(studyId: string, ids: string[], tags: string[]): Promise<SaveResult> {
  const w = await writer(studyId);
  if ("error" in w) return { error: w.error };
  const add = cleanTags(tags);
  if (!add.length) return { error: "Enter at least one tag." };
  if (!Array.isArray(ids) || !ids.length || ids.length > 200 || !ids.every(isUuid)) return { error: "Choose between 1 and 200 references." };
  const { data, error: readError } = await w.supabase.from("study_references").select("id, tags").in("id", ids).eq("study_id", studyId);
  if (readError) return { error: readError.message };
  for (const row of (data ?? []) as { id: string; tags: string[] | null }[]) {
    const { error } = await w.supabase.from("study_references").update({ tags: cleanTags([...(row.tags ?? []), ...add]), updated_at: new Date().toISOString() }).eq("id", row.id).eq("study_id", studyId);
    if (error) return { error: error.message };
  }
  touched(studyId);
  return {};
}

/**
 * Merge duplicates into the reference the user chose to keep: blanks are filled, nothing is overwritten, tags are combined. Citations in
 * Writing documents, linked PDFs, reading notes, screening decisions and team shares move to the kept reference before the duplicates
 * are deleted (study_references_merge, plan PR 33).
 */
export async function mergeReferences(studyId: string, keepId: string, removeIds: string[]): Promise<SaveResult> {
  const w = await writer(studyId);
  if ("error" in w) return { error: w.error };
  if (!isUuid(keepId) || !Array.isArray(removeIds) || !removeIds.length || removeIds.length > 20 || !removeIds.every(isUuid) || removeIds.includes(keepId)) return { error: "Choose one reference to keep and the duplicates to merge into it." };
  const { data, error: readError } = await w.supabase.from("study_references").select("*").in("id", [keepId, ...removeIds]).eq("study_id", studyId);
  if (readError) return { error: readError.message };
  const rows = (data ?? []) as (RefRow & { id: string })[];
  const keep = rows.find((r) => r.id === keepId);
  const others = rows.filter((r) => r.id !== keepId);
  if (!keep || others.length !== removeIds.length) return { error: "Those references were not found in this study." };
  const merged = mergeInto(rowToRef(keep), others.map(rowToRef));
  const fields = refToRowFields(merged, keep.source ?? "manual");
  const tags = cleanTags([...(keep.tags ?? []), ...others.flatMap((o) => o.tags ?? [])]);
  const { error } = await w.supabase.from("study_references").update({ ...fields, source: keep.source ?? fields.source, tags, updated_at: new Date().toISOString() }).eq("id", keepId).eq("study_id", studyId);
  if (error) return { error: error.message };
  // Writing documents that cite a duplicate, re-pointed here and saved by the merge only if unchanged since this read.
  const from = new Set(removeIds);
  const { data: docs, error: docsError } = await w.supabase.from("manuscripts").select("id, content, revision").eq("study_id", studyId);
  if (docsError) return { error: "Could not read the project's documents, so nothing was merged. Try again." };
  const documents = ((docs ?? []) as { id: string; content: Doc; revision: number }[])
    .map((d) => ({ d, r: repointCitations(d.content, from, keepId) }))
    .filter((x) => x.r.changed > 0)
    .map((x) => ({ id: x.d.id, revision: x.d.revision, content: x.r.doc }));
  const { error: mergeError } = await w.supabase.rpc("study_references_merge", { p_study: studyId, p_keep: keepId, p_remove: removeIds, p_documents: documents });
  if (mergeError) {
    if (/document_changed/.test(mergeError.message)) return { error: "A document citing these references was saved while merging. Nothing was merged; try again." };
    if (/function .*study_references_merge|Could not find the function/i.test(mergeError.message)) return { error: "Merging needs a database update first (20270128090000_reference_merge.sql)." };
    return { error: mergeError.message };
  }
  touched(studyId);
  return {};
}

/**
 * Looks up a missing DOI or PubMed ID for up to 40 of the project's references (plan PR 33). Proposes; changes nothing. A reference
 * with one identifier gets the other from the same record (basis "identifier"); one with neither is matched by title, year and first
 * author in Crossref (basis "title"). Read access is enough to look; saving needs write access (addIdentifiers).
 */
export async function findMissingIdentifiers(studyId: string): Promise<{ proposals?: Proposal[]; checked?: number; remaining?: number; error?: string }> {
  if (!isUuid(studyId)) return { error: "Unknown project." };
  const a = await requireProject(studyId, "read");
  if (!a.ok) return { error: a.error };
  const { data, error } = await a.supabase.from("study_references").select("*").eq("study_id", studyId).or("doi.is.null,pmid.is.null").order("created_at", { ascending: false }).limit(200);
  if (error) return { error: "Could not read the references." };
  const all = ((data ?? []) as (RefRow & { id: string })[]).map((row) => { const r = rowToRef(row); return { id: row.id, title: r.title, year: r.year ?? null, authors: r.authors, doi: r.doi ?? null, pmid: r.pmid ?? null } satisfies IdRow; });
  const batch = all.slice(0, 40);
  const { fetchVerifiedWork, searchLiterature } = await import("@/lib/literature/search");
  const lookOne = async (r: IdRow): Promise<Proposal | null> => {
    try {
      if (r.doi || r.pmid) {
        const w = await fetchVerifiedWork(r.doi ? { doi: r.doi } : { pmid: r.pmid!, source: "pubmed" });
        // Only the same record: its DOI or PMID must be the one the reference already has.
        if (!w || (r.doi && normalizeDoi(w.doi) !== normalizeDoi(r.doi)) || (!r.doi && w.pmid !== r.pmid)) return null;
        return proposalFor(r, w, "identifier");
      }
      const res = await searchLiterature({ source: "crossref", title: r.title, pageSize: 5 });
      const w = res.works.find((x) => sameWork(r, x));
      if (!w) return null;
      // Crossref seldom carries the PubMed ID; ask for it by the DOI just found.
      const full = w.doi ? await fetchVerifiedWork({ doi: w.doi }).catch(() => null) : null;
      return proposalFor(r, full && full.doi === w.doi ? full : w, "title");
    } catch { return null; }
  };
  const proposals: Proposal[] = [];
  for (let i = 0; i < batch.length; i += 4) {
    const got = await Promise.all(batch.slice(i, i + 4).map(lookOne));
    proposals.push(...got.filter((p): p is Proposal => !!p));
  }
  return { proposals, checked: batch.length, remaining: Math.max(0, all.length - batch.length) };
}

/** Saves the identifiers the researcher ticked, into empty fields only. A DOI or PMID already in the project elsewhere is skipped. */
export async function addIdentifiers(studyId: string, accepted: unknown): Promise<{ saved?: number; skipped?: number; error?: string }> {
  const w = await writer(studyId);
  if ("error" in w) return { error: w.error };
  const items = cleanAccepted(accepted);
  if (!items.length) return { error: "Tick at least one identifier to add." };
  const { data, error } = await w.supabase.from("study_references").select("id, doi, pmid").eq("study_id", studyId);
  if (error) return { error: "Could not read the references." };
  const rows = (data ?? []) as { id: string; doi: string | null; pmid: string | null }[];
  const byId = new Map(rows.map((r) => [r.id, r]));
  const dois = new Set(rows.map((r) => r.doi).filter(Boolean)), pmids = new Set(rows.map((r) => r.pmid).filter(Boolean));
  let saved = 0, skipped = 0;
  for (const it of items) {
    const row = byId.get(it.refId);
    if (!row) { skipped++; continue; }
    const patch: Record<string, string> = {};
    if (it.doi && !row.doi && !dois.has(it.doi)) { patch.doi = it.doi; dois.add(it.doi); }
    if (it.pmid && !row.pmid && !pmids.has(it.pmid)) { patch.pmid = it.pmid; pmids.add(it.pmid); }
    if (!Object.keys(patch).length) { skipped++; continue; }
    const { error: upError } = await w.supabase.from("study_references").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", it.refId).eq("study_id", studyId);
    if (upError) { skipped++; continue; }
    saved++;
  }
  touched(studyId);
  return { saved, skipped };
}

/**
 * Checks the project's saved references against retraction records: OpenAlex (from the Retraction Watch database) for DOIs and
 * PubMed for PubMed IDs. Nothing is stored; the answer is shown to the user. Read access is enough.
 */
export async function checkRetractions(studyId: string): Promise<{ retracted?: string[]; checked?: number; withoutIds?: number; error?: string }> {
  if (!isUuid(studyId)) return { error: "Unknown project." };
  const a = await requireProject(studyId, "read");
  if (!a.ok) return { error: a.error };
  const { data, error } = await a.supabase.from("study_references").select("id, doi, pmid").eq("study_id", studyId).limit(1000);
  if (error) return { error: "Could not read the references." };
  const rows = (data ?? []) as { id: string; doi: string | null; pmid: string | null }[];
  const { findRetracted } = await import("@/lib/literature/search");
  const { normalizeDoi } = await import("@/lib/refs/model");
  try {
    const r = await findRetracted({ dois: rows.map((x) => x.doi ?? "").filter(Boolean), pmids: rows.filter((x) => !x.doi && x.pmid).map((x) => x.pmid!) });
    const retracted = rows.filter((x) => (x.doi && r.dois.has(normalizeDoi(x.doi) ?? "")) || (!x.doi && x.pmid && r.pmids.has(x.pmid))).map((x) => x.id);
    return { retracted, checked: r.checked, withoutIds: rows.filter((x) => !x.doi && !x.pmid).length };
  } catch (e) {
    return { error: e instanceof Error && e.message ? e.message : "The retraction check could not reach its sources. Try again later." };
  }
}
