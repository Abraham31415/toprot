"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { adminDb } from "@/lib/pdf/store";
import { isUuid } from "@/lib/refs/validate";
import { AnswerContentSchema, ComparisonContentSchema, noteTitle, pageKey, pagesOf, reverifyAnswer, reverifyComparison, type PageText } from "@/lib/pdf/ai-notes";
import type { AskResult, VerifiedPaper } from "@/lib/pdf/qa";

// Saved AI notes: an answer or a comparison kept for later. Private to their owner. Created here with the service role after every
// verified quote has been checked again against the PDF's stored text (read as the user, so only PDFs they can read count).

export type SaveNoteInput = { kind: "answer"; question: string; result: AskResult } | { kind: "comparison"; papers: VerifiedPaper[] };
export type AiNoteSummary = { id: string; kind: "answer" | "comparison"; title: string; created_at: string };
export type AiNote = AiNoteSummary & { question: string | null; content: AskResult | { papers: VerifiedPaper[] } };

async function me() {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  return user ? { db, userId: user.id } : null;
}

export async function saveAiNote(input: SaveNoteInput): Promise<{ id: string; downgraded: number } | { error: string }> {
  const m = await me();
  if (!m) return { error: "Sign in to continue." };
  const question = input.kind === "answer" ? String(input.question ?? "").replace(/\s+/g, " ").trim().slice(0, 1000) : null;
  const parsed = input.kind === "answer" ? AnswerContentSchema.safeParse(input.result) : input.kind === "comparison" ? ComparisonContentSchema.safeParse({ papers: input.papers }) : null;
  if (!parsed?.success) return { error: "That note could not be saved (unexpected content)." };
  const content = parsed.data as AskResult | { papers: VerifiedPaper[] };

  // The PDFs and pages involved, read as the user.
  const docIds = [...new Set("papers" in content ? content.papers.map((p) => p.documentId) : [...content.points.map((p) => p.documentId), ...content.sources.map((s) => s.documentId)].filter((d): d is string => !!d))].slice(0, 20);
  const pages = pagesOf(content).filter((p) => docIds.includes(p.documentId));
  const titles = new Map<string, string>();
  const texts = new Map<string, PageText>();
  if (docIds.length) {
    const { data: docs } = await m.db.from("pdf_documents").select("id, title").in("id", docIds);
    for (const d of docs ?? []) titles.set(d.id as string, d.title as string);
    const pageNums = [...new Set(pages.map((p) => p.page))];
    if (pageNums.length) {
      const { data: chunks, error } = await m.db.from("pdf_chunks").select("document_id, page, idx, text, ocr")
        .in("document_id", [...titles.keys()]).in("page", pageNums).order("idx", { ascending: true }).limit(5000);
      if (error) return { error: "Could not check the note against your PDFs. Try again." };
      for (const c of chunks ?? []) {
        const k = pageKey(c.document_id as string, c.page as number);
        const prev = texts.get(k);
        texts.set(k, { text: prev ? `${prev.text}\n\n${c.text}` : (c.text as string), ocr: (prev?.ocr ?? false) || c.ocr === true });
      }
    }
  }
  const lookup = (d: string, p: number) => texts.get(pageKey(d, p));
  let stored: AskResult | { papers: VerifiedPaper[] };
  let before = 0, after = 0;
  if ("papers" in content) {
    const papers = reverifyComparison(content.papers, lookup, titles);
    before = content.papers.flatMap((p) => p.cells).filter((c) => c.status === "verified").length;
    after = papers.flatMap((p) => p.cells).filter((c) => c.status === "verified").length;
    stored = { papers };
  } else {
    stored = reverifyAnswer(content, lookup, titles);
    before = content.points.filter((p) => p.status === "verified").length;
    after = stored.points.filter((p) => p.status === "verified").length;
  }
  const title = noteTitle(input.kind, question, "papers" in stored ? stored.papers : []);
  const { data, error } = await adminDb().from("pdf_ai_notes").insert({
    owner_id: m.userId, kind: input.kind, title, question, content: stored, document_ids: docIds,
  }).select("id").single();
  if (error || !data) return { error: error?.message.includes("pdf_ai_notes_full") ? "You have 1,000 saved notes, the most allowed. Delete some to save more." : "Could not save the note. Try again." };
  revalidatePath("/library");
  return { id: data.id as string, downgraded: Math.max(before - after, 0) };
}

export async function getAiNote(id: string): Promise<AiNote | { error: string }> {
  const m = await me();
  if (!m) return { error: "Sign in to continue." };
  if (!isUuid(id)) return { error: "Invalid request." };
  const { data } = await m.db.from("pdf_ai_notes").select("id, kind, title, question, content, created_at").eq("id", id).eq("owner_id", m.userId).maybeSingle();
  return data ? (data as AiNote) : { error: "That note no longer exists." };
}

export async function deleteAiNote(id: string): Promise<{ error?: string }> {
  const m = await me();
  if (!m) return { error: "Sign in to continue." };
  if (!isUuid(id)) return { error: "Invalid request." };
  const { data, error } = await m.db.from("pdf_ai_notes").delete().eq("id", id).eq("owner_id", m.userId).select("id");
  if (error || !data?.length) return { error: "Could not delete the note." };
  revalidatePath("/library");
  return {};
}
