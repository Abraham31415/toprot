import type { SupabaseClient } from "@supabase/supabase-js";
import { embeddingsEnabled, embedTexts, vectorLiteral } from "./embed";
import { fuseChunks, type ChunkRow } from "./hybrid";

// Server only. Passages for an AI call: word search and, when Voyage embeddings are configured, meaning search, fused into one list.
// Both searches run with the caller's own client, so row-level security decides which PDFs are read. If meaning search is not
// available (no key, the service is down, or the database function is missing) word search alone is used.

export async function hybridPassages(db: SupabaseClient, query: string, documentIds: string[], limit: number): Promise<ChunkRow[]> {
  const q = query.replace(/\s+/g, " ").trim().slice(0, 1000);
  if (!q || !documentIds.length) return [];
  const want = Math.min(limit * 2, 60);
  const words = db.rpc("search_pdf_chunks", { p_query: q, p_document_ids: documentIds, p_limit: want });
  let meaning: (ChunkRow & { similarity: number })[] = [];
  if (embeddingsEnabled()) {
    try {
      const [v] = await embedTexts([q], "query");
      const r = await db.rpc("search_pdf_chunks_by_meaning", { p_embedding: vectorLiteral(v), p_document_ids: documentIds, p_limit: want });
      if (!r.error) meaning = (r.data ?? []) as (ChunkRow & { similarity: number })[];
    } catch { /* word search only */ }
  }
  const w = await words;
  return fuseChunks((w.data ?? []) as ChunkRow[], meaning, limit);
}
