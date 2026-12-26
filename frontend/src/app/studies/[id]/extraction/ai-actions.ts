"use server";

import Anthropic from "@anthropic-ai/sdk";
import { filingsForReference } from "@/lib/pdf/filing";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";
import { UNTRUSTED_SYSTEM_NOTICE, runAiOperation } from "@/lib/ai";
import { callStructured } from "@/lib/ai/structured";
import { pickFillPassages } from "@/lib/evidence/fill";
import type { Passage } from "@/lib/pdf/qa";
import { hybridPassages } from "@/lib/pdf/retrieve";
import { rowToRef, type RefRow } from "@/lib/refs/convert";
import { shortCitation } from "@/lib/literature/convert";
import { expandFields } from "@/lib/review/extraction";
import { formState } from "@/lib/review/extraction-server";
import { checkFill, FILL_FIELDS, fieldQuery, fillSchema, fillSystem, fillUser, type FillCheck } from "@/lib/review/extraction-fill";

// "Fill from the PDF" on the extraction form. Reads the study's own PDF (only one the caller can read: row-level security decides),
// asks the model for a value per form field with a supporting quote, and returns only the values that pass the checks in
// lib/review/extraction-fill.ts. Nothing is written here: the reviewer accepts each value and saves the form. Metered as
// "extraction_fill" (20270306090000_extraction_fill.sql).

export type ExtractionFillResponse = { ok: true; result: FillCheck & { pdfTitle: string; credits: number; skippedFields: number } } | { ok: false; error: string };

type Chunk = { chunk_id: number; document_id: string; page: number; idx: number; text: string };

export async function proposeExtraction(studyId: string, referenceId: string, idempotencyKey: string): Promise<ExtractionFillResponse> {
  if (!isUuid(studyId) || !isUuid(referenceId) || typeof idempotencyKey !== "string" || idempotencyKey.length < 8 || idempotencyKey.length > 100) {
    return { ok: false, error: "Invalid request." };
  }
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false, error: "AI help is not configured yet (the ANTHROPIC_API_KEY environment variable is missing)." };

  const [form, { data: incl }, { data: refRow }] = await Promise.all([
    formState(a.supabase, studyId),
    a.supabase.from("reference_screening").select("full_text").eq("study_id", studyId).eq("reference_id", referenceId).maybeSingle(),
    a.supabase.from("study_references").select("*").eq("id", referenceId).eq("study_id", studyId).maybeSingle(),
  ]);
  if (incl?.full_text !== "include") return { ok: false, error: "Only studies included at full text can be extracted." };
  if (!refRow) return { ok: false, error: "That reference is no longer in this project." };
  // Results fields once per outcome, each named with its outcome so the values are taken for the right one.
  const all = expandFields(form?.fields ?? [], form?.outcomes ?? []).map((f) => (f.key.includes("@") ? { ...f, label: `${f.label} (${f.group})` } : f));
  if (!all.length) return { ok: false, error: "Set up the extraction form first." };
  const fields = all.slice(0, FILL_FIELDS);

  const filedIds = (await filingsForReference(a.supabase, referenceId)).map((f) => f.documentId);
  const { data: pdf } = filedIds.length
    ? await a.supabase.from("pdf_documents").select("id, title, text_source").in("id", filedIds).eq("status", "ready").order("created_at", { ascending: false }).limit(1).maybeSingle()
    : { data: null };
  if (!pdf) return { ok: false, error: "No PDF with searchable text is linked to this study. Upload the paper in the Library and link it to this reference first." };

  const { data: chunkRows } = await a.supabase.from("pdf_chunks").select("id, document_id, page, idx, text").eq("document_id", pdf.id)
    .order("page", { ascending: true }).order("idx", { ascending: true }).limit(600);
  const chunks: Chunk[] = (chunkRows ?? []).map((x) => ({ chunk_id: x.id as number, document_id: x.document_id as string, page: x.page as number, idx: x.idx as number, text: x.text as string }));
  if (!chunks.length) return { ok: false, error: "The linked PDF has no searchable text." };
  const whole = pickFillPassages(chunks, []);
  const fits = whole.length === chunks.length;
  const hits = fits ? [] : (await Promise.all(fields.map((f) => hybridPassages(a.supabase, fieldQuery(f), [pdf.id as string], 4)))).flat();
  const chosen = fits ? whole : pickFillPassages(chunks, hits);
  const ocr = pdf.text_source !== "pdf";
  const passages: Passage[] = chosen.map((x, i) => ({ n: i + 1, documentId: pdf.id as string, title: pdf.title as string, page: x.page, text: x.text, ...(ocr ? { ocr: true } : {}) }));

  const r = rowToRef(refRow as RefRow & { id: string });
  const system = fillSystem(fields) + UNTRUSTED_SYSTEM_NOTICE;
  const user = fillUser({ label: shortCitation(r.authors, r.year), title: r.title }, passages);
  const schema = fillSchema(fields);
  const client = new Anthropic();
  const outcome = await runAiOperation({
    db: createAdminClient(), userId: a.userId, feature: "extraction_fill", idempotencyKey, studyId,
    inputChars: system.length + user.length, untrustedText: passages.map((p) => p.text).join("\n"),
    call: async ({ model, maxOutputTokens, signal }) => {
      const res = await callStructured(client, { model, maxTokens: maxOutputTokens, system, user, schema, effort: "medium", signal });
      return { value: checkFill(res.value, fields, passages), usage: res.usage };
    },
  });
  if (!outcome.ok) return { ok: false, error: outcome.message };
  return { ok: true, result: { ...outcome.value, pdfTitle: pdf.title as string, credits: outcome.chargedCredits, skippedFields: all.length - fields.length } };
}
