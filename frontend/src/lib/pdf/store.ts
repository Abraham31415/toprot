// Server only: import this from server actions and route handlers, never from a client component.
// The PDF library's writes that the browser is not allowed to make: library entries, their text, and deleting stored files. They use
// the service-role client, so every caller must first confirm the signed-in user owns the document (or, for cleanup, act only on files
// that have no library entry).

import { createAdminClient } from "@/lib/supabase/admin";
import type { Chunk } from "./chunk";

export const PDF_BUCKET = "research-pdfs";
/** An upload with no library entry this old is abandoned: registering a PDF takes at most a minute. */
export const ABANDONED_AFTER_MINUTES = 15;

type Admin = ReturnType<typeof createAdminClient>;

export function adminDb(): Admin {
  return createAdminClient();
}

/** Deletes stored files. Failures are logged, not thrown: a file left behind is found and removed by the cleanup. */
export async function removeStoredFiles(admin: Admin, paths: string[]): Promise<number> {
  let removed = 0;
  for (let i = 0; i < paths.length; i += 100) {
    const batch = paths.slice(i, i + 100);
    const { data, error } = await admin.storage.from(PDF_BUCKET).remove(batch);
    if (error) console.warn(JSON.stringify({ evt: "pdf_storage_remove_failed", count: batch.length, detail: error.message }));
    else removed += data?.length ?? 0;
  }
  return removed;
}

/** Inserts passages for a document in batches. Returns an error message, or null. */
export async function insertChunks(admin: Admin, documentId: string, chunks: Chunk[], ocr = false): Promise<string | null> {
  for (let i = 0; i < chunks.length; i += 400) {
    const rows = chunks.slice(i, i + 400).map((c) => ({ document_id: documentId, page: c.page, idx: c.idx, text: c.text, ...(ocr ? { ocr: true } : {}) }));
    const { error } = await admin.from("pdf_chunks").insert(rows);
    if (error) return error.message;
  }
  return null;
}

/**
 * Deletes uploads that never became library entries (the upload finished but registering failed, timed out or the tab closed).
 * With a user, only that user's folder; without, everyone's (the daily job). Returns how many files were deleted.
 */
export async function cleanupAbandonedUploads(admin: Admin, opts: { userId?: string; olderThanMinutes?: number; limit?: number } = {}): Promise<number> {
  try {
    const { data, error } = await admin.rpc("research_pdf_orphans", {
      p_older_than: `${Math.max(opts.olderThanMinutes ?? ABANDONED_AFTER_MINUTES, 5)} minutes`,
      p_user: opts.userId ?? null,
      p_limit: opts.limit ?? 500,
    });
    if (error) throw new Error(error.message);
    const names = (Array.isArray(data) ? (data as { name?: unknown }[]) : []).map((r) => r.name).filter((n): n is string => typeof n === "string");
    return names.length ? await removeStoredFiles(admin, names) : 0;
  } catch (e) {
    // Never throws: whatever is left is found again next time.
    console.warn(JSON.stringify({ evt: "pdf_orphans_cleanup_failed", detail: String((e as Error).message ?? e).slice(0, 200) }));
    return 0;
  }
}
