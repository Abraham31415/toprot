"use server";

import { createHash, randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { chunkDocument, MAX_CHUNKS } from "@/lib/pdf/chunk";
import { extractPdf, guessTitle, PdfError } from "@/lib/pdf/extract";
import { ocrEnabled, pagesNeedingOcr } from "@/lib/pdf/ocr";
import { adminDb, cleanupAbandonedUploads, insertChunks, PDF_BUCKET, removeStoredFiles } from "@/lib/pdf/store";
import { cleanTags, isUuid } from "@/lib/refs/validate";
import { normalizeDoi } from "@/lib/refs/model";
import { pdfsForDois } from "@/lib/refs/pdf-in-library";
import { samePaperAs, type SamePaper } from "@/lib/pdf/duplicates";
import { chooseReference, escapeLike, linkNote, type AutoLink, type RefMatch } from "@/lib/pdf/link";
import { FullTextError, cleanProxyPrefix, findFreeCopies } from "@/lib/literature/fulltext";
import { PdfFetchError, fetchPdf } from "@/lib/literature/fetch-pdf";
import { saveWorksToStudy } from "@/app/literature/actions";
import { parseLimits, refusalMessage, uploadVerdict } from "@/lib/pdf/limits";
import { embeddingsEnabled } from "@/lib/pdf/embed";
import { embedPending } from "@/lib/pdf/embed-store";
import { noteLimitHit } from "@/lib/analytics/usage-count";

// The PDF library is private to its owner, unless the owner shares a PDF with the team of the project it is linked to (read only). Files live in the research-pdfs bucket under "<user id>/<document id>.pdf";
// every table is protected by row-level security. Text is extracted here on the server from the stored file, never
// taken from the browser, so what search and question answering see is what is really in the PDF. The browser can read its own entries
// and change their title, folder, tags, notes, DOI and links, but cannot create an entry, write text or delete or replace a stored file:
// those writes are made here with the service role, after the user's ownership is established.

type Db = Awaited<ReturnType<typeof createClient>>;
async function me(): Promise<{ db: Db; userId: string } | { error: string }> {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return { error: "Sign in to use your PDF library." };
  return { db, userId: user.id };
}

export type RegisterResult =
  | { ok: true; id: string; status: "ready" | "no_text"; pages: number; truncated: boolean; ocrPages: number; samePaper: SamePaper[]; linked: AutoLink | null }
  | { ok: false; error: string; duplicateOf?: string; /** The library is full (papers or storage), so later PDFs would fail too. */ limit?: true };

/**
 * Links a PDF to the user's own study reference with the same DOI, if there is exactly one (or one in `preferStudy`). Only the user's own
 * studies are searched: the database allows a PDF to be linked only to its owner's references. Made as the user, so that rule is checked again.
 */
async function autoLink(db: Db, userId: string, documentId: string, doi: string | null | undefined, preferStudy?: string | null): Promise<AutoLink | null> {
  const d = normalizeDoi(doi);
  if (!d) return null;
  const { data: studies } = await db.from("studies").select("id, title").eq("owner_id", userId).limit(500);
  if (!studies?.length) return null;
  const titles = new Map(studies.map((s) => [s.id as string, s.title as string]));
  const { data: refs } = await db.from("study_references").select("id, study_id, title, doi").in("study_id", [...titles.keys()]).ilike("doi", escapeLike(d)).limit(50);
  const candidates: RefMatch[] = (refs ?? []).map((r) => ({ id: r.id as string, studyId: r.study_id as string, studyTitle: titles.get(r.study_id as string) ?? "", title: r.title as string, doi: r.doi as string | null }));
  const { pick, ambiguous } = chooseReference(d, candidates, preferStudy);
  if (!pick) return ambiguous ? { ambiguous } : null;
  const { error } = await db.from("pdf_documents").update({ study_id: pick.studyId, reference_id: pick.id, updated_at: new Date().toISOString() }).eq("id", documentId);
  return error ? null : { studyTitle: pick.studyTitle, referenceTitle: pick.title };
}

/**
 * Call before uploading: deletes the user's own abandoned uploads (an upload whose registration failed or timed out) so they stop
 * taking up space. Uploads younger than 15 minutes are left alone, in case another tab is still registering one.
 */
export async function prepareUploads(): Promise<{ removed: number }> {
  const m = await me();
  if ("error" in m) return { removed: 0 };
  return { removed: await cleanupAbandonedUploads(adminDb(), { userId: m.userId }) };
}

export async function registerPdf(id: string, filename: string, studyId?: string | null): Promise<RegisterResult> {
  const m = await me();
  if ("error" in m) return { ok: false, error: m.error };
  if (!isUuid(id)) return { ok: false, error: "Invalid upload." };
  // The path is built from the signed-in user's id, so only a file in their own folder can ever be registered for them.
  const path = `${m.userId}/${id}.pdf`;
  const admin = adminDb();
  const discard = async () => { await removeStoredFiles(admin, [path]); };

  const { data: blob, error: dlError } = await m.db.storage.from(PDF_BUCKET).download(path);
  if (dlError || !blob) return { ok: false, error: "The upload did not arrive. Try again." };
  const bytes = new Uint8Array(await blob.arrayBuffer());
  // The plan's limits (the database checks them again when the entry is created).
  const { data: rawLimits } = await admin.rpc("pdf_library_usage", { p_user: m.userId });
  const limits = parseLimits(rawLimits);
  const tooBig = bytes.length > limits.maxFileBytes ? uploadVerdict({ ...limits, documents: 0, bytes: 0 }, bytes.length) : null;
  if (tooBig) { await discard(); return { ok: false, error: tooBig }; }

  let ex;
  try { ex = await extractPdf(bytes); }
  catch (e) { await discard(); return { ok: false, error: e instanceof PdfError ? e.message : "That PDF could not be read." }; }

  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const { data: dup } = await m.db.from("pdf_documents").select("id, title").eq("owner_id", m.userId).eq("sha256", sha256).maybeSingle();
  if (dup) { await discard(); return { ok: false, error: `You already have this file in your library as "${dup.title}".`, duplicateOf: dup.id as string }; }

  const chunks = chunkDocument(ex.pages).slice(0, MAX_CHUNKS);
  const title = guessTitle(ex.info, ex.pages[0] ?? "", filename);
  // A different file of probably the same paper (a preprint and the published version, say) is added, but the user is told.
  const { data: library } = await m.db.from("pdf_documents").select("id, title, doi").eq("owner_id", m.userId);
  const samePaper = samePaperAs({ title, doi: ex.doi ?? null }, (library ?? []) as { id: string; title: string; doi: string | null }[]).slice(0, 3);
  // Pages with no text layer are read by OCR afterwards, a batch at a time (see /api/library/ocr). Not when the text was cut off for length.
  const ocrPending = ocrEnabled() && !ex.truncated ? pagesNeedingOcr(ex.pages) : [];
  // Only the server creates library entries and writes their text (the browser cannot), so search and AI answers see only what the server
  // extracted from the stored file.
  const { error: insError } = await admin.from("pdf_documents").insert({
    id, owner_id: m.userId,
    title, original_filename: filename.slice(0, 255), storage_path: path, file_size: bytes.length, sha256,
    page_count: ex.pageCount, char_count: ex.pages.reduce((n, p) => n + p.length, 0), status: ex.status,
    metadata: { info: ex.info, truncated: ex.truncated }, doi: ex.doi ?? null, ocr_pending: ocrPending,
  });
  if (insError) {
    await discard();
    await noteLimitHit(insError.message);
    const refused = refusalMessage(limits, insError.message, bytes.length);
    if (refused) return { ok: false, error: refused, ...(/pdf_library_full|pdf_quota_exceeded/.test(insError.message) ? { limit: true as const } : {}) };
    if (insError.message.includes("owner_hash")) return { ok: false, error: "You already have this file in your library." };
    return { ok: false, error: "Could not add the PDF to your library." };
  }
  const chunkError = await insertChunks(admin, id, chunks);
  if (chunkError) {
    await admin.from("pdf_documents").delete().eq("id", id).eq("owner_id", m.userId);
    await discard();
    return { ok: false, error: "Could not index the PDF text. Try again." };
  }
  // Meaning search: the new passages' embeddings, best effort (anything left is done the first time meaning search is used).
  if (embeddingsEnabled()) {
    try { await embedPending(admin, { userId: m.userId, documentId: id }, 768); }
    catch (e) { console.warn(JSON.stringify({ evt: "pdf_embed_failed", document: id, detail: String((e as Error).message).slice(0, 200) })); }
  }
  // Links are made as the user, so the database checks the study and reference are theirs. A reference with the PDF's DOI is linked
  // automatically; otherwise a study the upload came from is linked on its own.
  const prefer = studyId && isUuid(studyId) ? studyId : null;
  const linked = await autoLink(m.db, m.userId, id, ex.doi, prefer);
  // A PDF added from a project is filed under it, and added to its References if it is not there yet. Before the filing migration, the
  // old single link is made instead.
  if (prefer && (await filePdf(id, prefer)).error && !(linked && "studyTitle" in linked)) await linkPdf(id, prefer, null);
  revalidatePath("/library");
  return { ok: true, id, status: ex.status, pages: ex.pageCount, truncated: ex.truncated, ocrPages: ocrPending.length, samePaper, linked };
}

export async function updatePdf(id: string, patch: { title?: string; folder?: string | null; tags?: string[]; notes?: string | null; doi?: string | null }): Promise<{ error?: string; linked?: AutoLink }> {
  const m = await me();
  if ("error" in m) return m;
  if (!isUuid(id)) return { error: "Invalid request." };
  const row: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (patch.title !== undefined) { const t = patch.title.replace(/\s+/g, " ").trim(); if (!t || t.length > 300) return { error: "The title must be 1 to 300 characters." }; row.title = t; }
  if (patch.folder !== undefined) { const f = patch.folder?.replace(/\s+/g, " ").trim() ?? ""; if (f.length > 80) return { error: "Folder names are up to 80 characters." }; row.folder = f || null; }
  if (patch.tags !== undefined) row.tags = cleanTags(patch.tags);
  if (patch.notes !== undefined) { if ((patch.notes ?? "").length > 5000) return { error: "Notes are up to 5000 characters." }; row.notes = patch.notes?.trim() || null; }
  // "doi:10...", "https://doi.org/10..." and a bare DOI are all accepted, as elsewhere.
  if (patch.doi !== undefined) { const raw = patch.doi?.trim() ?? ""; const d = normalizeDoi(raw); if (raw && !d) return { error: "That does not look like a DOI." }; row.doi = d ?? null; }
  // Only the owner edits a PDF; a PDF shared with the user's project is readable but not theirs.
  const { data: before } = await m.db.from("pdf_documents").select("doi, reference_id").eq("id", id).eq("owner_id", m.userId).maybeSingle();
  if (!before) return { error: "That PDF no longer exists." };
  const { error } = await m.db.from("pdf_documents").update(row).eq("id", id).eq("owner_id", m.userId);
  if (error) return { error: "Could not save the changes." };
  // A DOI added or corrected on a PDF that is not linked yet links it to the matching reference, as on upload.
  let linked: AutoLink | null = null;
  if (row.doi && row.doi !== before.doi && !before.reference_id) linked = await autoLink(m.db, m.userId, id, row.doi as string);
  revalidatePath("/library"); revalidatePath(`/library/${id}`);
  return linked ? { linked } : {};
}

export async function deletePdf(id: string): Promise<{ error?: string }> {
  const m = await me();
  if ("error" in m) return m;
  if (!isUuid(id)) return { error: "Invalid request." };
  // The owner's own entry only: a PDF shared with the user's project is visible to them but is not theirs to delete.
  const { data: row } = await m.db.from("pdf_documents").select("storage_path").eq("id", id).eq("owner_id", m.userId).maybeSingle();
  if (!row) return { error: "That PDF no longer exists." };
  const { data: gone, error } = await m.db.from("pdf_documents").delete().eq("id", id).eq("owner_id", m.userId).select("id");
  if (error || !gone?.length) return { error: "Could not delete the PDF." };
  // The browser cannot delete stored files, so the server does, now that the user's own (row-level secured) delete has succeeded.
  // If this fails the file has no library entry any more, so the cleanup removes it later.
  await removeStoredFiles(adminDb(), [row.storage_path as string]);
  revalidatePath("/library");
  return {};
}

/** Links a PDF to one of the user's study references (or unlinks it with null). */
export async function linkPdf(id: string, studyId: string | null, referenceId: string | null): Promise<{ error?: string }> {
  const m = await me();
  if ("error" in m) return m;
  if (!isUuid(id) || (studyId && !isUuid(studyId)) || (referenceId && !isUuid(referenceId))) return { error: "Invalid request." };
  if (referenceId && studyId) {
    const { data: ref } = await m.db.from("study_references").select("id").eq("id", referenceId).eq("study_id", studyId).maybeSingle();
    if (!ref) return { error: "That reference is not in the chosen study." };
  }
  const { data: done, error } = await m.db.from("pdf_documents").update({ study_id: studyId, reference_id: referenceId, updated_at: new Date().toISOString() }).eq("id", id).eq("owner_id", m.userId).select("id");
  if (error) return { error: error.message.includes("pdf_link_forbidden") ? "You can only link to your own studies and references." : "Could not link the PDF." };
  if (!done?.length) return { error: "That PDF no longer exists." };
  revalidatePath(`/library/${id}`); revalidatePath("/library");
  return {};
}

/**
 * Shares a PDF with the team of the study it is linked to, or stops sharing it. Owner only. Linking it to another study, or unlinking
 * it, stops sharing (the database does this), so it never moves to another team unseen.
 */
export async function setPdfSharing(id: string, shared: boolean): Promise<{ error?: string }> {
  const m = await me();
  if ("error" in m) return m;
  if (!isUuid(id) || typeof shared !== "boolean") return { error: "Invalid request." };
  const { data: doc } = await m.db.from("pdf_documents").select("study_id").eq("id", id).eq("owner_id", m.userId).maybeSingle();
  if (!doc) return { error: "That PDF no longer exists." };
  if (shared && !doc.study_id) return { error: "Link the PDF to a study first; it is shared with that study's team." };
  const { error } = await m.db.from("pdf_documents").update({ shared_with_project: shared, updated_at: new Date().toISOString() }).eq("id", id).eq("owner_id", m.userId);
  if (error) return { error: "Could not change sharing." };
  revalidatePath(`/library/${id}`); revalidatePath("/library");
  if (doc.study_id) revalidatePath(`/studies/${doc.study_id}`, "layout");
  return {};
}

// Filing under projects (reorganisation plan, PR 8). A paper is filed under one or more of its owner's projects, like folders, each filing
// with its own reference and its own "share with this project's team" choice. Stored once, counted once.

const FILING_NOT_READY = "Filing papers under projects needs a database update that has not been applied yet.";
const filingMissing = (e: { message?: string; code?: string } | null) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /pdf_document_projects/.test(e.message ?? ""));

/**
 * The project's reference for this paper, without adding a duplicate: the reference with the same DOI if there is one, otherwise the
 * record looked up by DOI and saved (checked against the project's references first, as from the Literature Explorer), otherwise the
 * reference with the same title. Null when none fits; the paper is still filed.
 */
async function referenceForFiling(db: Db, studyId: string, doc: { title: string; doi: string | null }): Promise<{ id: string; added: boolean } | null> {
  const doi = normalizeDoi(doc.doi);
  if (doi) {
    const { data: same } = await db.from("study_references").select("id").eq("study_id", studyId).ilike("doi", escapeLike(doi)).limit(1);
    if (same?.length) return { id: same[0].id as string, added: false };
    const saved = await saveWorksToStudy(studyId, [{ doi }]);
    const refId = saved.referenceIds?.[0];
    if (!saved.error && refId) return { id: refId, added: saved.saved > 0 };
  }
  const { data: titled } = await db.from("study_references").select("id").eq("study_id", studyId).ilike("title", escapeLike(doc.title.trim())).limit(1);
  return titled?.length ? { id: titled[0].id as string, added: false } : null;
}

/** Files a PDF under one of the user's projects and adds it to that project's References (no duplicates). */
export async function filePdf(id: string, studyId: string): Promise<{ error?: string; note?: string }> {
  const m = await me();
  if ("error" in m) return m;
  if (!isUuid(id) || !isUuid(studyId)) return { error: "Invalid request." };
  const { data: doc } = await m.db.from("pdf_documents").select("title, doi").eq("id", id).eq("owner_id", m.userId).maybeSingle();
  if (!doc) return { error: "That PDF no longer exists." };
  const { data: study } = await m.db.from("studies").select("id").eq("id", studyId).eq("owner_id", m.userId).maybeSingle();
  if (!study) return { error: "You can file papers only under your own projects." };
  const { error } = await m.db.from("pdf_document_projects").upsert({ document_id: id, study_id: studyId }, { onConflict: "document_id,study_id", ignoreDuplicates: true });
  if (error) return { error: filingMissing(error) ? FILING_NOT_READY : "Could not file the paper." };
  const ref = await referenceForFiling(m.db, studyId, { title: doc.title as string, doi: (doc.doi as string | null) ?? null });
  let note = "Filed. Pick its reference below, or add it in the project's References.";
  if (ref) {
    const { error: refError } = await m.db.from("pdf_document_projects").update({ reference_id: ref.id }).eq("document_id", id).eq("study_id", studyId);
    if (!refError) note = ref.added ? "Filed, and added to the project's References." : "Filed, and linked to the paper already in the project's References.";
  }
  revalidatePath(`/library/${id}`); revalidatePath("/library"); revalidatePath(`/studies/${studyId}/references`);
  return { note };
}

/** Takes a PDF out of one project. The project's reference stays in its References; only the PDF's filing goes. */
export async function unfilePdf(id: string, studyId: string): Promise<{ error?: string }> {
  const m = await me();
  if ("error" in m) return m;
  if (!isUuid(id) || !isUuid(studyId)) return { error: "Invalid request." };
  const { error } = await m.db.from("pdf_document_projects").delete().eq("document_id", id).eq("study_id", studyId);
  if (error) return { error: filingMissing(error) ? FILING_NOT_READY : "Could not take the paper out of the project." };
  // The PDF's old single link, if it pointed here, goes too, so it does not file the paper again.
  await m.db.from("pdf_documents").update({ study_id: null, reference_id: null, updated_at: new Date().toISOString() }).eq("id", id).eq("owner_id", m.userId).eq("study_id", studyId);
  revalidatePath(`/library/${id}`); revalidatePath("/library"); revalidatePath(`/studies/${studyId}`, "layout");
  return {};
}

/** Changes which of the project's references a filed PDF is (null for none). */
export async function setFilingReference(id: string, studyId: string, referenceId: string | null): Promise<{ error?: string }> {
  const m = await me();
  if ("error" in m) return m;
  if (!isUuid(id) || !isUuid(studyId) || (referenceId !== null && !isUuid(referenceId))) return { error: "Invalid request." };
  const { data, error } = await m.db.from("pdf_document_projects").update({ reference_id: referenceId }).eq("document_id", id).eq("study_id", studyId).select("document_id");
  if (error) return { error: filingMissing(error) ? FILING_NOT_READY : error.message.includes("pdf_filing_reference_mismatch") ? "That reference is not in this project." : "Could not change the reference." };
  if (!data?.length) return { error: "The paper is not filed under that project." };
  revalidatePath(`/library/${id}`);
  return {};
}

/** Shares a filed PDF with that project's team, or stops sharing it. Other projects it is filed under are not affected. */
export async function setFilingShared(id: string, studyId: string, shared: boolean): Promise<{ error?: string }> {
  const m = await me();
  if ("error" in m) return m;
  if (!isUuid(id) || !isUuid(studyId) || typeof shared !== "boolean") return { error: "Invalid request." };
  const { data, error } = await m.db.from("pdf_document_projects").update({ shared_with_project: shared }).eq("document_id", id).eq("study_id", studyId).select("document_id");
  if (error) return { error: filingMissing(error) ? FILING_NOT_READY : "Could not change sharing." };
  if (!data?.length) return { error: "The paper is not filed under that project." };
  revalidatePath(`/library/${id}`); revalidatePath("/library"); revalidatePath(`/studies/${studyId}`, "layout");
  return {};
}

/**
 * Saves the PDF's DOI as a reference in the study and links the two. The record is fetched again from Crossref or OpenAlex by its DOI and
 * checked against the study's references first, exactly as when saving from the Literature Explorer: if the study already has the paper
 * (same DOI or PMID, or the same title, year and first author), the PDF is linked to that reference and nothing is added.
 */
export async function addReferenceFromPdf(id: string, studyId: string): Promise<{ error?: string; referenceId?: string; existed?: boolean }> {
  const m = await me();
  if ("error" in m) return m;
  if (!isUuid(id) || !isUuid(studyId)) return { error: "Invalid request." };
  const { data: doc } = await m.db.from("pdf_documents").select("doi").eq("id", id).eq("owner_id", m.userId).maybeSingle();
  if (!doc) return { error: "That PDF no longer exists." };
  const doi = normalizeDoi(doc?.doi as string | null);
  if (!doi) return { error: "This PDF has no DOI. Add one above, or add the reference by hand in the study." };
  const saved = await saveWorksToStudy(studyId, [{ doi }]);
  if (saved.error) return { error: saved.error };
  if (saved.failed.length) return { error: saved.failed[0].reason };
  const refId = saved.referenceIds?.[0];
  if (!refId) return { error: "The reference could not be saved. Try again." };
  const linked = await linkPdf(id, studyId, refId);
  return linked.error ? linked : { referenceId: refId, existed: saved.saved === 0 };
}

export async function getPageText(id: string, page: number): Promise<{ text: string; page: number; ocr: boolean } | { error: string }> {
  const m = await me();
  if ("error" in m) return m;
  if (!isUuid(id) || !Number.isInteger(page) || page < 1) return { error: "Invalid request." };
  const { data, error } = await m.db.from("pdf_chunks").select("text, ocr").eq("document_id", id).eq("page", page).order("idx", { ascending: true });
  if (error) return { error: "Could not load that page." };
  return { text: (data ?? []).map((c) => c.text as string).join("\n\n"), page, ocr: (data ?? []).some((c) => c.ocr === true) };
}

export async function getOriginalUrl(id: string): Promise<{ url: string } | { error: string }> {
  const m = await me();
  if ("error" in m) return m;
  if (!isUuid(id)) return { error: "Invalid request." };
  // Read as the user, so row-level security decides: their own PDF, or one shared with a project they are on. Stored files are readable
  // only from their owner's folder, so the server signs the link once that read has succeeded.
  const { data: row } = await m.db.from("pdf_documents").select("storage_path").eq("id", id).maybeSingle();
  if (!row) return { error: "That PDF no longer exists." };
  const { data, error } = await adminDb().storage.from(PDF_BUCKET).createSignedUrl(row.storage_path as string, 900);
  if (error || !data) return { error: "Could not open the file." };
  return { url: data.signedUrl };
}

/** `match` is set by meaning search: found by its words, by its meaning, or both. */
export type SearchHit = { documentId: string; title: string; page: number; headline: string; rank: number; match?: "words" | "meaning" | "both" };

export async function searchLibrary(query: string, documentIds?: string[]): Promise<{ hits: SearchHit[] } | { error: string }> {
  const m = await me();
  if ("error" in m) return m;
  const q = query.trim().slice(0, 300);
  if (q.length < 2) return { hits: [] };
  const ids = documentIds?.length ? documentIds.filter(isUuid).slice(0, 100) : null;
  const { data, error } = await m.db.rpc("search_pdf_chunks", { p_query: q, p_document_ids: ids, p_limit: 40 });
  if (error) return { error: "Search failed. Try again." };
  const rows = (data ?? []) as { document_id: string; page: number; headline: string; rank: number }[];
  const titles = new Map<string, string>();
  const docIds = [...new Set(rows.map((r) => r.document_id))];
  if (docIds.length) {
    const { data: docs } = await m.db.from("pdf_documents").select("id, title").in("id", docIds);
    for (const d of docs ?? []) titles.set(d.id as string, d.title as string);
  }
  return { hits: rows.map((r) => ({ documentId: r.document_id, title: titles.get(r.document_id) ?? "PDF", page: r.page, headline: r.headline, rank: r.rank })) };
}

// ---- Annotations: the user's own notes and highlighted passages, tied to a PDF page ----

const COLORS = ["yellow", "green", "blue", "pink"];
export async function addAnnotation(documentId: string, a: { page: number; quote?: string; note?: string; color?: string }): Promise<{ error?: string; id?: string }> {
  const m = await me();
  if ("error" in m) return m;
  if (!isUuid(documentId) || !Number.isInteger(a.page) || a.page < 1) return { error: "Invalid request." };
  const quote = a.quote?.replace(/\s+/g, " ").trim().slice(0, 2000) || null;
  const note = a.note?.trim().slice(0, 5000) || null;
  if (!quote && !note) return { error: "Select some text or write a note." };
  const { data: doc } = await m.db.from("pdf_documents").select("page_count").eq("id", documentId).single();
  if (!doc) return { error: "That PDF no longer exists." };
  if (doc.page_count && a.page > (doc.page_count as number)) return { error: "That page does not exist in this PDF." };
  const { data, error } = await m.db.from("pdf_annotations").insert({ document_id: documentId, page: a.page, quote, note, color: COLORS.includes(a.color ?? "") ? a.color : "yellow" }).select("id").single();
  if (error || !data) return { error: "Could not save the annotation." };
  return { id: data.id as string };
}

export async function updateAnnotation(id: string, patch: { note?: string | null; color?: string }): Promise<{ error?: string }> {
  const m = await me();
  if ("error" in m) return m;
  if (!isUuid(id)) return { error: "Invalid request." };
  const row: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (patch.note !== undefined) row.note = patch.note?.trim().slice(0, 5000) || null;
  if (patch.color !== undefined && COLORS.includes(patch.color)) row.color = patch.color;
  const { error } = await m.db.from("pdf_annotations").update(row).eq("id", id);
  return error ? { error: "Could not update the annotation. A highlight needs its text or a note." } : {};
}

export async function deleteAnnotation(id: string): Promise<{ error?: string }> {
  const m = await me();
  if ("error" in m) return m;
  if (!isUuid(id)) return { error: "Invalid request." };
  const { error } = await m.db.from("pdf_annotations").delete().eq("id", id);
  return error ? { error: "Could not delete the annotation." } : {};
}

// ---- Free full texts saved from a DOI, and the user's library link ----

export type SaveFromDoiResult =
  | { ok: true; id: string; note?: string }
  | { ok: false; error: string; duplicateOf?: string; /** The library is full (papers or storage). */ limit?: true; /** No free PDF of the paper was found. */ noCopy?: true };

/** How many of the free PDFs a lookup returns are tried before giving up. */
const PDF_TRIES = 3;
/**
 * Time for finding and downloading one paper's free PDF. Reading the file into the library comes after and needs time too, so
 * together they stay inside the page's 60 seconds; a slow site is given up on rather than holding the request open.
 */
const LOOKUP_MS = 8_000;
const DOWNLOAD_BUDGET_MS = 35_000;
const MIN_TRY_MS = 5_000;

/**
 * Saves a free PDF of a paper to the user's library. The server asks Unpaywall for the paper's free copies by DOI and downloads
 * the first PDF it lists that really is one; no address from the browser is fetched. The file is stored in the user's own folder
 * and registered as an upload is (text extracted, checked against the plan's limits and the library's duplicates), then linked
 * to the reference it was saved from, or to the user's reference with the same DOI.
 */
export async function savePdfFromDoi(doiInput: string, opts: { studyId?: string | null; referenceId?: string | null } = {}): Promise<SaveFromDoiResult> {
  const m = await me();
  if ("error" in m) return { ok: false, error: m.error };
  const doi = normalizeDoi(typeof doiInput === "string" ? doiInput : "");
  if (!doi) return { ok: false, error: "That is not a valid DOI." };
  const studyId = opts.studyId && isUuid(opts.studyId) ? opts.studyId : null;
  const referenceId = studyId && opts.referenceId && isUuid(opts.referenceId) ? opts.referenceId : null;
  if (referenceId) {
    const { data: ref } = await m.db.from("study_references").select("doi").eq("id", referenceId).eq("study_id", studyId!).maybeSingle();
    if (!ref || normalizeDoi(ref.doi as string | null) !== doi) return { ok: false, error: "That reference is not in the study, or has another DOI." };
  }

  const admin = adminDb();
  const { data: rawLimits } = await admin.rpc("pdf_library_usage", { p_user: m.userId });
  const limits = parseLimits(rawLimits);
  const full = uploadVerdict(limits, 1);
  // One byte is never over the limit per file, so this refusal is always a full library.
  if (full) return { ok: false, error: full, limit: true };

  let copies;
  try { copies = await findFreeCopies(doi, { email: process.env.LITERATURE_MAILTO || undefined, timeoutMs: LOOKUP_MS }); }
  catch (e) { return { ok: false, error: e instanceof FullTextError ? e.message : "The free copy could not be looked up. Try again." }; }
  const pdfUrls = [...new Set(copies.map((c) => c.pdfUrl).filter((u): u is string => !!u))].slice(0, PDF_TRIES);
  if (!pdfUrls.length) return { ok: false, noCopy: true, error: copies.length ? "The free copy is a web page, not a PDF file. Open it and download the PDF there, then upload it to your library." : "No free copy of this paper was found." };

  let bytes: Uint8Array | null = null;
  let why = "";
  const deadline = Date.now() + DOWNLOAD_BUDGET_MS;
  for (const url of pdfUrls) {
    const left = deadline - Date.now();
    if (left < MIN_TRY_MS) { why = why || "The site holding the PDF did not respond in time."; break; }
    try { bytes = await fetchPdf(url, { maxBytes: limits.maxFileBytes, timeoutMs: Math.min(20_000, left) }); break; }
    catch (e) {
      if (e instanceof PdfFetchError && e.kind === "too_large") { why = uploadVerdict({ ...limits, documents: 0, bytes: 0 }, limits.maxFileBytes + 1) ?? "The PDF is over your plan's limit per file."; continue; }
      why = e instanceof PdfFetchError ? e.message : "The PDF could not be downloaded.";
    }
  }
  if (!bytes) return { ok: false, error: `${why || "The PDF could not be downloaded."} You can open the free version and upload the file yourself.` };

  await cleanupAbandonedUploads(admin, { userId: m.userId });
  const id = randomUUID();
  // Stored as the user, so the storage rules check it is their own folder.
  const { error: upError } = await m.db.storage.from(PDF_BUCKET).upload(`${m.userId}/${id}.pdf`, bytes, { contentType: "application/pdf", upsert: false });
  if (upError) return { ok: false, error: "Could not store the PDF. Try again." };
  const reg = await registerPdf(id, `${doi.replace(/[^a-z0-9._-]+/gi, "_").slice(0, 200)}.pdf`, studyId);
  if (!reg.ok) return reg;

  // The PDF is the paper with this DOI, whatever its text says, so the DOI is recorded and the link made from it.
  const { data: doc } = await m.db.from("pdf_documents").select("doi, reference_id").eq("id", id).eq("owner_id", m.userId).maybeSingle();
  if (doc && !doc.doi) await m.db.from("pdf_documents").update({ doi, updated_at: new Date().toISOString() }).eq("id", id).eq("owner_id", m.userId);
  let note = "";
  if (referenceId) {
    const l = await linkPdf(id, studyId, referenceId);
    note = l.error ? "It could not be linked to the reference; link it from the PDF's page." : "Linked to the reference.";
  } else if (doc && !doc.reference_id) {
    note = linkNote(await autoLink(m.db, m.userId, id, doi, studyId)) ?? "";
  } else if (reg.linked) note = linkNote(reg.linked) ?? "";
  revalidatePath("/library");
  return { ok: true, id, ...(note ? { note } : {}) };
}

/** Most DOIs looked up at once: a page of search results is 20. */
const MAX_DOI_LOOKUP = 100;

/**
 * Which of these papers already have a PDF in the user's own library, matched by DOI as the references list does: normalised DOI
 * to PDF id. Lets Literature Explorer say "PDF in your library" after a reload, or for a PDF saved or uploaded elsewhere.
 */
export async function pdfsInLibraryForDois(dois: string[]): Promise<Record<string, string>> {
  const m = await me();
  if ("error" in m || !Array.isArray(dois)) return {};
  const wanted = dois.filter((d): d is string => typeof d === "string").slice(0, MAX_DOI_LOOKUP);
  if (!wanted.some((d) => normalizeDoi(d))) return {};
  // DOIs read from a PDF's text keep their own case, so the match is made here on the normalised form, not in the query.
  const { data } = await m.db.from("pdf_documents").select("id, doi").eq("owner_id", m.userId).not("doi", "is", null)
    .order("created_at", { ascending: false }).limit(5000);
  return pdfsForDois(wanted, (data ?? []) as { id: string; doi: string | null }[]);
}

/** The user's library link prefix, or null when none is set. */
export async function getLibraryAccess(): Promise<string | null> {
  const m = await me();
  if ("error" in m) return null;
  const { data } = await m.db.from("user_library_access").select("proxy_prefix").eq("user_id", m.userId).maybeSingle();
  return (data?.proxy_prefix as string | undefined) ?? null;
}

/** Sets or (with an empty value) clears the user's library link prefix. */
export async function saveLibraryAccess(prefix: string): Promise<{ error?: string }> {
  const m = await me();
  if ("error" in m) return m;
  if (!String(prefix ?? "").trim()) {
    const { error } = await m.db.from("user_library_access").delete().eq("user_id", m.userId);
    return error ? { error: "Could not clear the library link." } : {};
  }
  const clean = cleanProxyPrefix(prefix);
  if (!clean) return { error: "Enter your library's link as an https address, for example https://proxy.example.edu/login?url=" };
  const { error } = await m.db.from("user_library_access").upsert({ user_id: m.userId, proxy_prefix: clean, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (error) return { error: /user_library_access/.test(error.message) && /does not exist|schema cache/i.test(error.message) ? "Library links are not set up yet on this site." : "Could not save the library link." };
  revalidatePath("/library");
  return {};
}
