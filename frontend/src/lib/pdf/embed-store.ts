// Server only: computes and stores embeddings for passages that have none yet. Uses the service role, so callers must pass only the
// signed-in user's own id or a document they have just confirmed is theirs.

import type { createAdminClient } from "@/lib/supabase/admin";
import { embedTexts, EMBED_BATCH, vectorLiteral } from "./embed";

type Admin = ReturnType<typeof createAdminClient>;
export type EmbedOutcome = { done: number; remaining: number } | { error: string };

const NOT_SET_UP = "Meaning-based search is not set up on the database yet.";

/** Passages of the user's own PDFs still without an embedding, or null if the database has no embedding column (migration not run). */
export async function pendingEmbeddings(admin: Admin, userId: string): Promise<number | null> {
  const { count, error } = await admin.from("pdf_chunks").select("id, pdf_documents!inner(owner_id)", { count: "exact", head: true })
    .eq("pdf_documents.owner_id", userId).is("embedding", null);
  return error ? null : count ?? 0;
}

/** Embeds up to `limit` passages without an embedding, of one document or of all the user's PDFs. */
export async function embedPending(admin: Admin, scope: { userId: string; documentId?: string }, limit = EMBED_BATCH * 3): Promise<EmbedOutcome> {
  let q = admin.from("pdf_chunks").select("id, text, pdf_documents!inner(owner_id)").eq("pdf_documents.owner_id", scope.userId).is("embedding", null);
  if (scope.documentId) q = q.eq("document_id", scope.documentId);
  const { data, error } = await q.order("id").limit(limit);
  if (error) return { error: NOT_SET_UP };
  const rows = (data ?? []) as unknown as { id: number; text: string }[];
  if (rows.length) {
    const vectors = await embedTexts(rows.map((r) => r.text), "document");
    const { error: setError } = await admin.rpc("pdf_set_embeddings", { p_rows: rows.map((r, i) => ({ id: r.id, e: vectorLiteral(vectors[i]) })) });
    if (setError) return { error: NOT_SET_UP };
  }
  const remaining = scope.documentId ? 0 : await pendingEmbeddings(admin, scope.userId);
  return { done: rows.length, remaining: remaining ?? 0 };
}
