import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/refs/validate";
import { chunkPage, MAX_CHUNKS } from "@/lib/pdf/chunk";
import { MAX_TOTAL_CHARS } from "@/lib/pdf/extract";
import { ocrEnabled, openRecognizer } from "@/lib/pdf/ocr";
import { adminDb, insertChunks, PDF_BUCKET } from "@/lib/pdf/store";

// Reads a scanned PDF's image-only pages with OCR, a batch at a time. The browser calls this repeatedly until nothing is left, so no
// single request runs past the time limit, and a closed tab simply resumes the next time the PDF is opened. The text is produced here from
// the stored file and written with the service role; the browser only says which of its own PDFs to continue.

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Stop starting new pages after this long, leaving time for the slowest page and the database writes. */
const BUDGET_MS = 35_000;
const CLAIM_SECONDS = 75;
/** Average characters per page needed to call a document searchable (as in extract.ts). */
const MIN_CHARS_PER_PAGE = 25;

export type OcrResponse = { remaining: number; done: number; status: "ready" | "no_text"; busy?: boolean } | { error: string };

const json = (body: OcrResponse, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: Request) {
  if (!ocrEnabled()) return json({ error: "OCR is switched off." }, 503);
  const body = (await req.json().catch(() => null)) as { id?: unknown } | null;
  const id = typeof body?.id === "string" ? body.id : "";
  if (!isUuid(id)) return json({ error: "Invalid request." }, 400);

  // Ownership is checked as the user: row-level security only returns their own PDFs.
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return json({ error: "Sign in to use your PDF library." }, 401);
  const { data: doc } = await db.from("pdf_documents").select("id, owner_id, storage_path, page_count, char_count, status, ocr_pending").eq("id", id).maybeSingle();
  if (!doc || doc.owner_id !== user.id) return json({ error: "That PDF no longer exists." }, 404);
  const status = doc.status === "ready" ? "ready" : "no_text";
  if (!(doc.ocr_pending as number[]).length) return json({ remaining: 0, done: 0, status });

  const admin = adminDb();
  const claim = await admin.rpc("pdf_ocr_claim", { p_document_id: id, p_seconds: CLAIM_SECONDS });
  const pending = (claim.data ?? null) as number[] | null;
  if (claim.error) return json({ error: "OCR is not available yet." }, 503);
  if (!pending) return json({ remaining: (doc.ocr_pending as number[]).length, done: 0, status, busy: true });

  const started = Date.now();
  const done: number[] = [];
  let addedChars = 0;
  let failure: string | null = null;
  try {
    const { data: blob, error } = await admin.storage.from(PDF_BUCKET).download(doc.storage_path as string);
    if (error || !blob) throw new Error("download_failed");
    const { count: existingChunks } = await admin.from("pdf_chunks").select("id", { count: "exact", head: true }).eq("document_id", id);
    let chunkBudget = MAX_CHUNKS - (existingChunks ?? 0);
    let charBudget = MAX_TOTAL_CHARS - ((doc.char_count as number) ?? 0);
    const reader = await openRecognizer(new Uint8Array(await blob.arrayBuffer()));
    try {
      for (const page of pending) {
        if (Date.now() - started > BUDGET_MS) break;
        if (page < 1 || page > ((doc.page_count as number) ?? 0)) { done.push(page); continue; }
        let text = "";
        try { text = (await reader.read(page)).text; } catch { /* an unreadable page is skipped, not retried forever */ }
        text = text.slice(0, Math.max(charBudget, 0));
        const chunks = text ? chunkPage(page, text).slice(0, Math.max(chunkBudget, 0)) : [];
        if (chunks.length) {
          // The page's text layer had almost nothing (that is why it was queued), so OCR replaces it.
          const { data: old } = await admin.from("pdf_chunks").select("text").eq("document_id", id).eq("page", page);
          const oldChars = (old ?? []).reduce((n, c) => n + (c.text as string).length, 0);
          const { error: delError } = await admin.from("pdf_chunks").delete().eq("document_id", id).eq("page", page);
          if (delError) throw new Error(delError.message);
          const insError = await insertChunks(admin, id, chunks, true);
          if (insError) throw new Error(insError);
          const chars = chunks.reduce((n, c) => n + c.text.length, 0);
          addedChars += chars - oldChars;
          charBudget -= chars;
          chunkBudget -= chunks.length - (old ?? []).length;
        }
        done.push(page);
      }
    } finally {
      await reader.close();
    }
  } catch (e) {
    failure = (e as Error).message;
    console.warn(JSON.stringify({ evt: "pdf_ocr_failed", document: id, detail: failure.slice(0, 200) }));
  }

  // Record progress (also after a failure, so finished pages are not read again) and release the claim.
  const remaining = pending.filter((p) => !done.includes(p));
  const charCount = Math.max(((doc.char_count as number) ?? 0) + addedChars, 0);
  const pages = Math.max((doc.page_count as number) ?? 1, 1);
  const newStatus: "ready" | "no_text" = charCount / pages >= MIN_CHARS_PER_PAGE ? "ready" : status;
  const [{ count: ocrChunks }, { count: pdfChunks }] = await Promise.all([
    admin.from("pdf_chunks").select("id", { count: "exact", head: true }).eq("document_id", id).eq("ocr", true),
    admin.from("pdf_chunks").select("id", { count: "exact", head: true }).eq("document_id", id).eq("ocr", false),
  ]);
  const textSource = ocrChunks ? (pdfChunks ? "mixed" : "ocr") : "pdf";
  await admin.from("pdf_documents").update({
    ocr_pending: remaining, ocr_claimed_until: null, char_count: charCount, status: newStatus, text_source: textSource,
  }).eq("id", id);
  // A batch that read nothing (for example the file could not be downloaded) stops the browser's loop; the pages stay queued, so opening
  // the PDF later tries again.
  if (failure !== null && done.length === 0) return json({ error: "OCR could not read this PDF just now. Try again later." }, 500);
  return json({ remaining: remaining.length, done: done.length, status: newStatus });
}
