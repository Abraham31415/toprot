import Link from "next/link";
import { filingsForDocuments } from "@/lib/pdf/filing";
import { redirect, notFound } from "next/navigation";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/refs/validate";
import { SavedNoteView } from "@/components/library/saved-note-view";
import { AnswerContentSchema, ComparisonContentSchema } from "@/lib/pdf/ai-notes";
import type { AskResult, VerifiedPaper } from "@/lib/pdf/qa";

export const metadata = { title: "Saved AI note" };

export default async function SavedNotePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  const supabase = await createClient();
  const { data: note } = await supabase.from("pdf_ai_notes").select("id, kind, title, question, content, document_ids, created_at").eq("id", id).eq("owner_id", profile.id).maybeSingle();
  if (!note) notFound();
  const parsed = note.kind === "comparison" ? ComparisonContentSchema.safeParse(note.content) : AnswerContentSchema.safeParse(note.content);
  if (!parsed.success) notFound();
  const content = parsed.data as AskResult | { papers: VerifiedPaper[] };
  // The user's own PDFs in the note that are linked to a study reference, so their quotes can go to that study's evidence table.
  const ids = (note.document_ids as string[] | null) ?? [];
  const filed = ids.length ? await filingsForDocuments(supabase, ids) : new Map<string, { referenceId: string | null }[]>();
  const { data: own } = ids.length ? await supabase.from("pdf_documents").select("id").in("id", ids).eq("owner_id", profile.id) : { data: [] };
  const linked = (own ?? []).filter((d) => (filed.get(d.id as string) ?? []).some((f) => f.referenceId));
  const saved = new Date(note.created_at as string).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
  return (
    <div className="min-h-screen bg-paper">
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <Link href="/library" className="text-xs text-cobalt hover:underline">Back to the PDF library</Link>
        <h1 className="mt-2 text-xl font-semibold text-navy">{note.title as string}</h1>
        <p className="mt-1 text-xs text-navy/60">Saved {note.kind === "comparison" ? "comparison" : "answer"}, {saved} UTC. Quotes were checked against your PDFs when it was saved; deleting or replacing a PDF later does not change this note.</p>
        {note.question && <p className="mt-3 rounded-md border border-line bg-white p-3 text-sm text-navy"><span className="font-medium">Question:</span> {note.question as string}</p>}
        <SavedNoteView id={note.id as string} title={note.title as string} content={content} sendable={(linked ?? []).map((d) => d.id as string)} />
      </main>
    </div>
  );
}
