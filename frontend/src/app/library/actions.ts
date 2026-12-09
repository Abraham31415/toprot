"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { chunkDocument, MAX_CHUNKS } from "@/lib/pdf/chunk";
import { extractPdf, guessTitle, PdfError } from "@/lib/pdf/extract";
import { ocrEnabled, pagesNeedingOcr } from "@/lib/pdf/ocr";
import { adminDb, cleanupAbandonedUploads, insertChunks, PDF_BUCKET, removeStoredFiles } from "@/lib/pdf/store";
import { cleanTags, isUuid } from "@/lib/refs/validate";
import { normalizeDoi } from "@/lib/refs/model";
import { samePaperAs, type SamePaper } from "@/lib/pdf/duplicates";
import { chooseReference, escapeLike, type AutoLink, type RefMatch } from "@/lib/pdf/link";
import { saveWorksToStudy } from "@/app/literature/actions";
import { parseLimits, refusalMessage, uploadVerdict } from "@/lib/pdf/limits";
import { embeddingsEnabled } from "@/lib/pdf/embed";
import { embedPending } from "@/lib/pdf/embed-store";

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
  | { ok: false; error: string; duplicateOf?: string };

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
    const refused = refusalMessage(limits, insError.message, bytes.length);
    if (refused) return { ok: false, error: refused };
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
  if (prefer && !(linked && "studyTitle" in linked)) await linkPdf(id, prefer, null);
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
  if (patch.doi !== undefined) { const d = patch.doi?.trim().toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, "") ?? ""; if (d && !/^10\.\d{4,9}\/\S+$/.test(d)) return { error: "That does not look like a DOI." }; row.doi = d || null; }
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
