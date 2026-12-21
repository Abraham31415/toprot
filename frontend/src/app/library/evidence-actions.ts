"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/refs/validate";
import { EVIDENCE_COLUMNS, MAX_ROWS, cleanCells, isColumn, type EvidenceColumn } from "@/lib/evidence/model";
import { appendEntry, evidenceEntry, quoteOnPage } from "@/lib/pdf/evidence-quote";
import { evidenceFiling, filingsForDocuments } from "@/lib/pdf/filing";

// From the PDF library to the evidence table: a highlight, or a verified quote from an AI answer or comparison, is added to the reading
// notes of the study reference the PDF is linked to. The quote is checked against the PDF page's stored text first, so the evidence table
// only ever quotes what the paper says. Writing the notes needs write access to the project (owners and editors), as in the evidence table.

export type SendResult = { ok: true; column: string; studyId: string } | { ok: false; error: string };

export async function sendToEvidence(documentId: string, input: { page: number; quote: string; note?: string | null; column: string; studyId?: string | null }): Promise<SendResult> {
  if (input?.studyId != null && !isUuid(input.studyId)) return { ok: false, error: "Invalid request." };
  if (!isUuid(documentId) || !Number.isInteger(input?.page) || input.page < 1 || typeof input.quote !== "string" || !isColumn(input.column)) return { ok: false, error: "Invalid request." };
  const column: EvidenceColumn = input.column;
  if (input.quote.length > 2000 || (input.note ?? "").length > 5000) return { ok: false, error: "That passage is too long for the evidence table." };

  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return { ok: false, error: "Sign in to continue." };
  // The PDF (row-level security: the user's own, or one shared with their project), and the project reference it is filed against. A PDF
  // filed under several projects goes to the named one, or else the first it was filed under with a reference.
  const { data: doc } = await db.from("pdf_documents").select("id").eq("id", documentId).maybeSingle();
  if (!doc) return { ok: false, error: "That PDF no longer exists." };
  const filing = evidenceFiling((await filingsForDocuments(db, [documentId])).get(documentId) ?? [], input.studyId);
  if (!filing?.referenceId) return { ok: false, error: "File this PDF under a project and pick its reference first (Projects, on the PDF's page)." };
  const studyId = filing.studyId, referenceId = filing.referenceId;
  const access = await requireProject(studyId, "write");
  if (!access.ok) return { ok: false, error: access.error };

  const { data: chunks, error: chunkError } = await db.from("pdf_chunks").select("text, ocr").eq("document_id", documentId).eq("page", input.page).order("idx", { ascending: true });
  if (chunkError) return { ok: false, error: "Could not read the PDF's text. Try again." };
  const pageText = (chunks ?? []).map((c) => c.text as string).join("\n\n");
  const quote = quoteOnPage(pageText, input.quote);
  if (!quote) return { ok: false, error: `That passage was not found in the text of PDF page ${input.page}, so it was not added.` };
  const entry = evidenceEntry(quote, input.page, { note: input.note, ocr: (chunks ?? []).some((c) => c.ocr === true) });
  const label = EVIDENCE_COLUMNS.find((c) => c.id === column)?.label ?? column;

  // Two tries: if someone else saves the row between the read and the write, read it again and append to their version.
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data: row, error: readError } = await access.supabase.from("study_evidence").select("id, cells, updated_at").eq("study_id", studyId).eq("reference_id", referenceId).maybeSingle();
    if (readError) return { ok: false, error: "Could not read the evidence table. Try again." };
    if (!row) {
      const { data: rows, error: countError } = await access.supabase.from("study_evidence").select("display_order").eq("study_id", studyId);
      if (countError) return { ok: false, error: "Could not read the evidence table. Try again." };
      if ((rows ?? []).length >= MAX_ROWS) return { ok: false, error: `The evidence table already holds ${MAX_ROWS} studies.` };
      const next = (rows ?? []).reduce((m, r) => Math.max(m, (r.display_order as number) ?? 0), -1) + 1;
      const { error } = await access.supabase.from("study_evidence").insert({ study_id: studyId, reference_id: referenceId, cells: { [column]: entry }, display_order: next, updated_by: access.userId });
      if (error && attempt === 0 && error.code === "23505") continue; // added by someone else a moment ago: append to it instead
      if (error) return { ok: false, error: "Could not add to the evidence table. Try again." };
      revalidatePath(`/studies/${studyId}/evidence`);
      return { ok: true, column: label, studyId };
    }
    const cells = cleanCells(row.cells);
    const value = appendEntry(cells[column], entry);
    if (value === null) return { ok: false, error: `The ${label} notes for this reference are full (4000 characters). Shorten them in the evidence table first.` };
    if (value === cells[column]) return { ok: true, column: label, studyId };
    const now = new Date().toISOString();
    const { data: saved, error } = await access.supabase.from("study_evidence").update({ cells: { ...cells, [column]: value }, updated_by: access.userId, updated_at: now })
      .eq("id", row.id as string).eq("study_id", studyId).eq("updated_at", row.updated_at as string).select("id");
    if (error) return { ok: false, error: "Could not add to the evidence table. Try again." };
    if (saved && saved.length) {
      revalidatePath(`/studies/${studyId}/evidence`);
      return { ok: true, column: label, studyId };
    }
  }
  return { ok: false, error: "Someone else is editing this reference's notes. Try again in a moment." };
}
