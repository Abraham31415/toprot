"use server";

import { filingsForReference } from "@/lib/pdf/filing";
import Anthropic from "@anthropic-ai/sdk";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";
import { UNTRUSTED_SYSTEM_NOTICE, runAiOperation } from "@/lib/ai";
import { callStructured } from "@/lib/ai/structured";
import { evidenceRefFor } from "@/lib/evidence/model";
import { buildFillUser, COLUMN_QUERIES, FILL_CHARS, FILL_COLUMNS, FILL_SYSTEM, FillSchema, pickFillPassages, verifyFill, type FillResult } from "@/lib/evidence/fill";
import type { Passage } from "@/lib/pdf/qa";
import { hybridPassages } from "@/lib/pdf/retrieve";
import type { RefRow } from "@/lib/refs/convert";

// "Fill this row from the PDF". Reads the reference's own PDF (only one the caller can read: row-level security decides), asks the
// model for a value per column with a supporting quote, and returns only the values whose quotes are found in the stored text. Nothing
// is written here: the researcher accepts each cell on the page and the table's normal save stores it. Metered as "evidence_fill".

export type FillResponse = { ok: true; result: FillResult & { pdfTitle: string; credits: number } } | { ok: false; error: string };

type Chunk = { chunk_id: number; document_id: string; page: number; idx: number; text: string };

export async function proposeEvidenceRow(studyId: string, rowId: string, idempotencyKey: string): Promise<FillResponse> {
  if (!isUuid(studyId) || !isUuid(rowId) || typeof idempotencyKey !== "string" || idempotencyKey.length < 8 || idempotencyKey.length > 100) {
    return { ok: false, error: "Invalid request." };
  }
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false, error: "AI help is not configured yet (the ANTHROPIC_API_KEY environment variable is missing)." };

  const { data: row } = await a.supabase.from("study_evidence").select("reference_id").eq("id", rowId).eq("study_id", studyId).maybeSingle();
  if (!row) return { ok: false, error: "That row is no longer in the evidence table." };
  const { data: refRow } = await a.supabase.from("study_references").select("*").eq("id", row.reference_id).eq("study_id", studyId).maybeSingle();
  if (!refRow) return { ok: false, error: "That reference is no longer in this project." };
  const ref = evidenceRefFor(refRow as RefRow & { id: string });

  // A PDF filed against this reference (lib/pdf/filing.ts), the newest first.
  const filedIds = (await filingsForReference(a.supabase, ref.id)).map((f) => f.documentId);
  const { data: pdf } = filedIds.length
    ? await a.supabase.from("pdf_documents").select("id, title, text_source").in("id", filedIds).eq("status", "ready").order("created_at", { ascending: false }).limit(1).maybeSingle()
    : { data: null };
  if (!pdf) return { ok: false, error: "No PDF with searchable text is linked to this reference. Upload the paper in the Library and link it to this reference first." };

  const { data: chunkRows } = await a.supabase.from("pdf_chunks").select("id, document_id, page, idx, text").eq("document_id", pdf.id)
    .order("page", { ascending: true }).order("idx", { ascending: true }).limit(600);
  const all: Chunk[] = (chunkRows ?? []).map((c) => ({ chunk_id: c.id as number, document_id: c.document_id as string, page: c.page as number, idx: c.idx as number, text: c.text as string }));
  if (!all.length) return { ok: false, error: "The linked PDF has no searchable text." };
  // Search per column only when the whole paper does not fit in one request.
  const fits = all.reduce((n, c) => n + c.text.length, 0) <= FILL_CHARS;
  const hits = fits ? [] : (await Promise.all(FILL_COLUMNS.map((c) => hybridPassages(a.supabase, COLUMN_QUERIES[c.id], [pdf.id as string], 6)))).flat();
  const chosen = pickFillPassages(all, hits);
  const ocr = pdf.text_source !== "pdf";
  const passages: Passage[] = chosen.map((c, i) => ({ n: i + 1, documentId: pdf.id as string, title: pdf.title as string, page: c.page, text: c.text, ...(ocr ? { ocr: true } : {}) }));

  const system = FILL_SYSTEM + UNTRUSTED_SYSTEM_NOTICE;
  const user = buildFillUser(ref, passages);
  const client = new Anthropic();
  const outcome = await runAiOperation({
    db: createAdminClient(), userId: a.userId, feature: "evidence_fill", idempotencyKey, studyId,
    inputChars: system.length + user.length, untrustedText: passages.map((p) => p.text).join("\n"),
    call: async ({ model, maxOutputTokens, signal }) => {
      const r = await callStructured(client, { model, maxTokens: maxOutputTokens, system, user, schema: FillSchema, effort: "medium", signal });
      return { value: verifyFill(r.value, passages), usage: r.usage };
    },
  });
  if (!outcome.ok) return { ok: false, error: outcome.message };
  return { ok: true, result: { ...outcome.value, pdfTitle: pdf.title as string, credits: outcome.chargedCredits } };
}
