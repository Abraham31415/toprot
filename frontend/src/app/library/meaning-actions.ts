"use server";

import { createClient } from "@/lib/supabase/server";
import { adminDb } from "@/lib/pdf/store";
import { embeddingsEnabled, embedTexts, EmbedError, vectorLiteral } from "@/lib/pdf/embed";
import { embedPending, pendingEmbeddings } from "@/lib/pdf/embed-store";
import { mergeHits, type MeaningHit, type WordHit } from "@/lib/pdf/hybrid";
import { isUuid } from "@/lib/refs/validate";
import { searchLibrary, type SearchHit } from "./actions";

// Meaning-based search in the PDF library: word search plus a comparison of embeddings (Voyage AI), merged into one list. The passages'
// embeddings are computed by the server from the stored text; the user's own PDFs are prepared on upload, and older ones the first time
// meaning search is used. Not charged to AI credits.

async function me() {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  return user ? { db, userId: user.id } : null;
}

export type MeaningStatus = { enabled: false } | { enabled: true; pending: number };

/** Whether meaning search is available, and how many of the user's passages still need preparing. */
export async function meaningSearchStatus(): Promise<MeaningStatus> {
  const m = await me();
  if (!m || !embeddingsEnabled()) return { enabled: false };
  const pending = await pendingEmbeddings(adminDb(), m.userId);
  return pending === null ? { enabled: false } : { enabled: true, pending };
}

/** Prepares a batch of the user's own passages for meaning search. Returns how many are left. */
export async function prepareMeaningSearch(): Promise<{ remaining: number } | { error: string }> {
  const m = await me();
  if (!m) return { error: "Sign in to use your PDF library." };
  if (!embeddingsEnabled()) return { error: "Meaning-based search is not available." };
  try {
    const r = await embedPending(adminDb(), { userId: m.userId });
    return "error" in r ? r : { remaining: r.remaining };
  } catch (e) {
    return { error: e instanceof EmbedError ? e.message : "Could not prepare your PDFs for meaning search. Try again." };
  }
}

/** Word and meaning search together over the user's library (or the named PDFs they can read). */
export async function searchByMeaning(query: string, documentIds?: string[]): Promise<{ hits: SearchHit[]; note?: string } | { error: string }> {
  const m = await me();
  if (!m) return { error: "Sign in to use your PDF library." };
  if (!embeddingsEnabled()) return { error: "Meaning-based search is not available." };
  const q = query.trim().slice(0, 300);
  if (q.length < 2) return { hits: [] };
  const ids = documentIds?.length ? documentIds.filter(isUuid).slice(0, 100) : null;
  let vector: number[];
  try { [vector] = await embedTexts([q], "query"); }
  catch (e) {
    // The embedding service is busy or down: still answer, with word matches only, and say so.
    const words = await searchLibrary(q, documentIds);
    if ("error" in words) return { error: e instanceof EmbedError ? e.message : "Meaning search failed. Try again." };
    const why = e instanceof EmbedError && e.busy ? "Meaning search is busy right now" : "Meaning search is unavailable right now";
    return { ...words, note: `${why}, so these results match your words only. Try again in a minute.` };
  }
  // Both searches run as the user, so row-level security decides which passages they can see.
  const [words, meaning] = await Promise.all([
    m.db.rpc("search_pdf_chunks", { p_query: q, p_document_ids: ids, p_limit: 40 }),
    m.db.rpc("search_pdf_chunks_by_meaning", { p_embedding: vectorLiteral(vector), p_document_ids: ids, p_limit: 40 }),
  ]);
  if (meaning.error) return { error: "Meaning search is not set up on the database yet." };
  const merged = mergeHits((words.data ?? []) as WordHit[], (meaning.data ?? []) as MeaningHit[], 40);
  const docIds = [...new Set(merged.map((h) => h.documentId))];
  const titles = new Map<string, string>();
  if (docIds.length) {
    const { data: docs } = await m.db.from("pdf_documents").select("id, title").in("id", docIds);
    for (const d of docs ?? []) titles.set(d.id as string, d.title as string);
  }
  return { hits: merged.map((h) => ({ documentId: h.documentId, title: titles.get(h.documentId) ?? "PDF", page: h.page, headline: h.headline, rank: h.score, match: h.match })) };
}
