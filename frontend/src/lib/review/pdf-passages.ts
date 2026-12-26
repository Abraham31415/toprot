import type { createClient } from "@/lib/supabase/server";
import { pickFillPassages } from "@/lib/evidence/fill";
import { filingsForReference, filingsForStudy } from "@/lib/pdf/filing";
import type { Passage } from "@/lib/pdf/qa";
import { hybridPassages } from "@/lib/pdf/retrieve";

// Server only. The PDF linked to a review record, read with the caller's session so row-level security decides which PDFs they may
// read, and the passages an AI helper reads: the whole paper when it fits, otherwise its opening and the passages each search finds.

type Client = Awaited<ReturnType<typeof createClient>>;
type Chunk = { chunk_id: number; document_id: string; page: number; idx: number; text: string };

export type StudyPdf = { id: string; title: string; pages: number };

/** The newest readable PDF with text linked to each of the project's references, by reference id. */
export async function linkedPdfs(db: Client, studyId: string): Promise<Record<string, StudyPdf>> {
  const filings = await filingsForStudy(db, studyId, { withReference: true, limit: 5000 });
  const ids = [...new Set(filings.map((f) => f.documentId))];
  const docs = new Map<string, { id: string; title: string; page_count: number | null; created_at: string }>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await db.from("pdf_documents").select("id, title, page_count, created_at").in("id", ids.slice(i, i + 200)).eq("status", "ready");
    for (const d of (data ?? []) as { id: string; title: string; page_count: number | null; created_at: string }[]) docs.set(d.id, d);
  }
  const out: Record<string, StudyPdf & { at: string }> = {};
  for (const f of filings) {
    const d = docs.get(f.documentId);
    if (!d || !f.referenceId) continue;
    const had = out[f.referenceId];
    if (!had || d.created_at > had.at) out[f.referenceId] = { id: d.id, title: d.title, pages: Math.max(d.page_count ?? 1, 1), at: d.created_at };
  }
  return Object.fromEntries(Object.entries(out).map(([k, { at: _at, ...v }]) => { void _at; return [k, v]; }));
}

/** The passages of the reference's PDF an AI helper reads, chosen with the searches given when the paper is too long to read whole. */
export async function pdfPassagesFor(db: Client, referenceId: string, queries: string[]): Promise<{ ok: true; pdf: StudyPdf; passages: Passage[] } | { ok: false; error: string }> {
  const filedIds = (await filingsForReference(db, referenceId)).map((f) => f.documentId);
  const { data: pdf } = filedIds.length
    ? await db.from("pdf_documents").select("id, title, text_source, page_count").in("id", filedIds).eq("status", "ready").order("created_at", { ascending: false }).limit(1).maybeSingle()
    : { data: null };
  if (!pdf) return { ok: false, error: "No PDF with searchable text is linked to this study. Upload the paper in the Library and link it to this reference first." };
  const { data: rows } = await db.from("pdf_chunks").select("id, document_id, page, idx, text").eq("document_id", pdf.id)
    .order("page", { ascending: true }).order("idx", { ascending: true }).limit(600);
  const chunks: Chunk[] = (rows ?? []).map((x) => ({ chunk_id: x.id as number, document_id: x.document_id as string, page: x.page as number, idx: x.idx as number, text: x.text as string }));
  if (!chunks.length) return { ok: false, error: "The linked PDF has no searchable text." };
  const whole = pickFillPassages(chunks, []);
  const fits = whole.length === chunks.length;
  const hits = fits ? [] : (await Promise.all(queries.slice(0, 20).map((q) => hybridPassages(db, q, [pdf.id as string], 4)))).flat();
  const chosen = fits ? whole : pickFillPassages(chunks, hits);
  const ocr = pdf.text_source !== "pdf";
  return {
    ok: true,
    pdf: { id: pdf.id as string, title: pdf.title as string, pages: Math.max((pdf.page_count as number | null) ?? 1, 1) },
    passages: chosen.map((x, i) => ({ n: i + 1, documentId: pdf.id as string, title: pdf.title as string, page: x.page, text: x.text, ...(ocr ? { ocr: true } : {}) })),
  };
}
