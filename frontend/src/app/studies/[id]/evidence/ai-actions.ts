"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { filingsForReference } from "@/lib/pdf/filing";
import Anthropic from "@anthropic-ai/sdk";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";
import { UNTRUSTED_SYSTEM_NOTICE, runAiOperation } from "@/lib/ai";
import { callStructured } from "@/lib/ai/structured";
import { cleanCells, customColumns, evidenceRefFor } from "@/lib/evidence/model";
import {
  ABSTRACT_CELLS, ABSTRACT_ROWS, ABSTRACT_SYSTEM, AbstractSchema, FILL_CHARS, FILL_SYSTEM, FillSchema, buildAbstractUser, buildFillUser, columnQuery, fillColumns, keepWaiting, neededColumns,
  pickFillPassages, readSuggestions, verifyAbstracts, verifyFill, type AbstractPaper, type CellSuggestion,
} from "@/lib/evidence/fill";
import type { Passage } from "@/lib/pdf/qa";
import { hybridPassages } from "@/lib/pdf/retrieve";
import { rowToRef, type RefRow } from "@/lib/refs/convert";

// Filling the evidence table with AI (lib/evidence/fill.ts): one row from its PDF, or up to ABSTRACT_ROWS rows from their abstracts. Only
// empty cells are asked about, and only values whose quotes and numbers are found in the stored text come back. No cell is written here:
// suggestions are kept for the page to show, and the researcher uses or dismisses each one. Metered as "evidence_fill" and
// "evidence_fill_abstracts", which only the paid plans have; the credit ledger enforces that.

/** `busy`: turned away only by the per-minute or at-once limit, so it can be sent again. `skip`: this row cannot be read, but others may be. */
export type FillResponse = { ok: true; suggestions: CellSuggestion[]; credits: number } | { ok: false; error: string; busy?: boolean; skip?: boolean };

type Chunk = { chunk_id: number; document_id: string; page: number; idx: number; text: string };
const NOT_CONFIGURED = "AI help is not configured yet (the ANTHROPIC_API_KEY environment variable is missing).";
const badKey = (k: unknown) => typeof k !== "string" || k.length < 8 || k.length > 100;

/** The project's own columns. None when they cannot be read (before the SQL that adds them has been run). */
async function projectColumns(db: SupabaseClient, studyId: string) {
  const { data } = await db.from("study_evidence_columns").select("key, label, help").eq("study_id", studyId).order("created_at", { ascending: true });
  return fillColumns(customColumns(data));
}

/** Kept so a reload shows them without paying again. If this fails the suggestions are still shown on the page. */
async function keep(db: SupabaseClient, studyId: string, userId: string, model: string, list: CellSuggestion[]) {
  if (!list.length) return;
  const now = new Date().toISOString();
  const { error } = await db.from("study_evidence_suggestions").upsert(list.map((s) => ({
    row_id: s.rowId, study_id: studyId, column_key: s.column, state: s.state, source: s.source, value: s.value, quote: s.quote, page: s.page, model, created_by: userId, created_at: now,
  })), { onConflict: "row_id,column_key" });
  if (error) console.error(JSON.stringify({ evt: "evidence_suggestions_not_kept", code: error.code }));
}

const failed = (o: { code: string; message: string }): FillResponse => ({ ok: false, error: o.message, ...(o.code === "rate_limited" || o.code === "too_many_concurrent" ? { busy: true } : {}) });

/** One row from the reference's own PDF (only one the caller can read: row-level security decides). `again` asks about every empty cell. */
export async function fillRowFromPdf(studyId: string, rowId: string, idempotencyKey: string, again = false): Promise<FillResponse> {
  if (!isUuid(studyId) || !isUuid(rowId) || badKey(idempotencyKey)) return { ok: false, error: "Invalid request." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false, error: NOT_CONFIGURED };

  const { data: row } = await a.supabase.from("study_evidence").select("reference_id, cells").eq("id", rowId).eq("study_id", studyId).maybeSingle();
  if (!row) return { ok: false, error: "That row is no longer in the evidence table.", skip: true };
  const [{ data: refRow }, columns, { data: past }] = await Promise.all([
    a.supabase.from("study_references").select("*").eq("id", row.reference_id).eq("study_id", studyId).maybeSingle(),
    projectColumns(a.supabase, studyId),
    a.supabase.from("study_evidence_suggestions").select("row_id, column_key, state, source, value, quote, page").eq("row_id", rowId),
  ]);
  if (!refRow) return { ok: false, error: "That reference is no longer in this project.", skip: true };
  const known = readSuggestions(past);
  const wanted = neededColumns(cleanCells(row.cells), columns, known, "pdf", again === true);
  if (!wanted.length) return { ok: false, error: "This row has no empty cells left to read for. Check its suggestions first.", skip: true };
  const ref = evidenceRefFor(refRow as RefRow & { id: string });

  // A PDF filed against this reference (lib/pdf/filing.ts), the newest first.
  const filedIds = (await filingsForReference(a.supabase, ref.id)).map((f) => f.documentId);
  const { data: pdf } = filedIds.length
    ? await a.supabase.from("pdf_documents").select("id, title, text_source").in("id", filedIds).eq("status", "ready").order("created_at", { ascending: false }).limit(1).maybeSingle()
    : { data: null };
  if (!pdf) return { ok: false, error: "No PDF with searchable text is linked to this reference. Upload the paper in the Library and link it to this reference first.", skip: true };

  const { data: chunkRows } = await a.supabase.from("pdf_chunks").select("id, document_id, page, idx, text").eq("document_id", pdf.id)
    .order("page", { ascending: true }).order("idx", { ascending: true }).limit(600);
  const all: Chunk[] = (chunkRows ?? []).map((c) => ({ chunk_id: c.id as number, document_id: c.document_id as string, page: c.page as number, idx: c.idx as number, text: c.text as string }));
  if (!all.length) return { ok: false, error: "The linked PDF has no searchable text.", skip: true };
  // Search per column only when the whole paper does not fit in one request.
  const fits = all.reduce((n, c) => n + c.text.length, 0) <= FILL_CHARS;
  const hits = fits ? [] : (await Promise.all(wanted.map((c) => hybridPassages(a.supabase, columnQuery(c), [pdf.id as string], 6)))).flat();
  const chosen = pickFillPassages(all, hits);
  const ocr = pdf.text_source !== "pdf";
  const passages: Passage[] = chosen.map((c, i) => ({ n: i + 1, documentId: pdf.id as string, title: pdf.title as string, page: c.page, text: c.text, ...(ocr ? { ocr: true } : {}) }));

  const system = FILL_SYSTEM + UNTRUSTED_SYSTEM_NOTICE;
  const user = buildFillUser(ref, passages, wanted);
  const client = new Anthropic();
  const outcome = await runAiOperation({
    db: createAdminClient(), userId: a.userId, feature: "evidence_fill", idempotencyKey, studyId,
    inputChars: system.length + user.length, untrustedText: user,
    call: async ({ model, maxOutputTokens, signal }) => {
      const r = await callStructured(client, { model, maxTokens: maxOutputTokens, system, user, schema: FillSchema, effort: "medium", signal });
      return { value: { list: keepWaiting(verifyFill(r.value, passages, rowId, wanted), known), model }, usage: r.usage };
    },
  });
  if (!outcome.ok) return failed(outcome);
  await keep(a.supabase, studyId, a.userId, outcome.value.model, outcome.value.list);
  return { ok: true, suggestions: outcome.value.list, credits: outcome.chargedCredits };
}

/** Up to ABSTRACT_ROWS rows from their saved abstracts. Rows with no abstract, or no empty cell to ask about, are left out. */
export async function fillRowsFromAbstracts(studyId: string, rowIds: string[], idempotencyKey: string, again = false): Promise<FillResponse> {
  const ids = [...new Set(Array.isArray(rowIds) ? rowIds : [])].filter((x) => typeof x === "string" && isUuid(x));
  if (!isUuid(studyId) || !ids.length || badKey(idempotencyKey)) return { ok: false, error: "Invalid request." };
  if (ids.length > ABSTRACT_ROWS) return { ok: false, error: `Ask for at most ${ABSTRACT_ROWS} rows at a time.` };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false, error: NOT_CONFIGURED };

  const [{ data: rows }, columns, { data: past }] = await Promise.all([
    a.supabase.from("study_evidence").select("id, reference_id, cells").eq("study_id", studyId).in("id", ids),
    projectColumns(a.supabase, studyId),
    a.supabase.from("study_evidence_suggestions").select("row_id, column_key, state, source, value, quote, page").in("row_id", ids),
  ]);
  const { data: refs } = await a.supabase.from("study_references").select("*").eq("study_id", studyId).in("id", (rows ?? []).map((r) => r.reference_id as string));
  const byRef = new Map((refs ?? []).map((r) => [r.id as string, r as RefRow & { id: string }]));
  const known = readSuggestions(past);
  const papers: AbstractPaper[] = [];
  for (const id of ids) {
    const row = (rows ?? []).find((r) => r.id === id), refRow = row && byRef.get(row.reference_id as string);
    const abstract = (refRow ? rowToRef(refRow).abstract ?? "" : "").trim();
    if (!row || !refRow || !abstract) continue;
    const wanted = neededColumns(cleanCells(row.cells), columns, known.filter((s) => s.rowId === id), "abstract", again === true);
    if (!wanted.length) continue;
    // Rows past the size of one request are left for the next one.
    if (papers.length && papers.reduce((n, p) => n + p.columns.length, 0) + wanted.length > ABSTRACT_CELLS) break;
    const ref = evidenceRefFor(refRow);
    papers.push({ n: papers.length + 1, rowId: id, label: ref.label, title: ref.title, abstract, columns: wanted });
  }
  if (!papers.length) return { ok: false, error: ids.length === 1 ? "This reference has no saved abstract, or no empty cells left to read for." : "None of these rows has an abstract and an empty cell.", skip: true };

  const system = ABSTRACT_SYSTEM + UNTRUSTED_SYSTEM_NOTICE;
  const user = buildAbstractUser(papers);
  const client = new Anthropic();
  const outcome = await runAiOperation({
    db: createAdminClient(), userId: a.userId, feature: "evidence_fill_abstracts", idempotencyKey, studyId,
    inputChars: system.length + user.length, untrustedText: user, timeoutMs: 120_000,
    call: async ({ model, maxOutputTokens, signal }) => {
      const r = await callStructured(client, { model, maxTokens: maxOutputTokens, system, user, schema: AbstractSchema, effort: "medium", signal });
      return { value: { list: verifyAbstracts(r.value, papers), model }, usage: r.usage };
    },
  });
  if (!outcome.ok) return failed(outcome);
  await keep(a.supabase, studyId, a.userId, outcome.value.model, outcome.value.list);
  return { ok: true, suggestions: outcome.value.list, credits: outcome.chargedCredits };
}
