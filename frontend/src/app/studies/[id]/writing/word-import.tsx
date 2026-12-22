"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FileUp } from "lucide-react";
import { Hint } from "@/components/ds";
import { CloudPickButtons } from "@/components/cloud/cloud-pick";
import { docxToDoc, DocxImportError, type DocxImport } from "@/lib/writing/docx-import";
import { createManuscriptFromWord } from "./actions";

const btn = "inline-flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1.5 text-xs font-medium text-navy hover:bg-hover disabled:opacity-50";

/** "Start from a Word file": the file is read in this browser, shown as a short summary, then saved as a new Writing document. */
export function WordImport({ studyId }: { studyId: string }) {
  const router = useRouter();
  const [read, setRead] = useState<(DocxImport & { title: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const take = async (file: File | undefined) => {
    setError(null); setRead(null);
    if (!file) return;
    if (!/\.docx$/i.test(file.name)) { setError(/\.doc$/i.test(file.name) ? "Older .doc files need saving as .docx in Word first." : "Choose a Word file (.docx)."); return; }
    try {
      const r = docxToDoc(new Uint8Array(await file.arrayBuffer()));
      setRead({ ...r, title: (r.title ?? file.name.replace(/\.docx$/i, "")).slice(0, 200) });
    } catch (e) { setError(e instanceof DocxImportError ? e.message : "That Word file could not be read."); }
  };
  const create = () => start(async () => {
    if (!read) return;
    const r = await createManuscriptFromWord(studyId, read.title, read.doc);
    if (r.error || !r.id) { setError(r.error ?? "Could not create the document."); return; }
    router.push(`/studies/${studyId}/writing/${r.id}`);
  });
  const left = read ? [
    read.leftOut.pictures && `${read.leftOut.pictures} picture${read.leftOut.pictures === 1 ? "" : "s"}`,
    read.leftOut.textBoxes && `${read.leftOut.textBoxes} text box${read.leftOut.textBoxes === 1 ? "" : "es"}`,
    read.leftOut.footnotes && `${read.leftOut.footnotes} footnote${read.leftOut.footnotes === 1 ? "" : "s"}`,
    read.leftOut.comments && `${read.leftOut.comments} comment${read.leftOut.comments === 1 ? "" : "s"}`,
  ].filter(Boolean) : [];

  return (
    <details className="mt-4 border-t border-line pt-3">
      <summary className="cursor-pointer text-sm font-medium text-navy">Or start from a Word file</summary>
      <div className="mt-2 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <label className={`${btn} cursor-pointer`}><FileUp className="h-3.5 w-3.5" aria-hidden="true" /> Choose .docx
            <input type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" className="sr-only" onChange={(e) => { void take(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
          <CloudPickButtons accept=".docx" onFiles={(files) => take(files[0])} />
        </div>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        {read && (
          <div className="rounded-md border border-line bg-soft/30 p-3 text-sm">
            <label className="block text-xs font-medium text-navy" htmlFor="word-title">Title</label>
            <input id="word-title" className="mt-1 w-full rounded-md border border-navy/25 px-3 py-2 text-sm" maxLength={200} value={read.title} onChange={(e) => setRead({ ...read, title: e.target.value })} />
            <p className="mt-2 text-xs text-navy/70">{read.words.toLocaleString("en-GB")} words, {read.doc.content.filter((n) => n.type === "heading").length} headings, {read.doc.content.filter((n) => n.type === "table").length} tables.{left.length ? ` Left out: ${left.join(", ")}.` : ""}</p>
            <button type="button" disabled={pending || !read.title.trim()} onClick={create} className="mt-2 rounded-md bg-cobalt px-4 py-2 text-sm font-medium text-white hover:bg-cobalt-dark disabled:opacity-50">{pending ? "Creating..." : "Create and open"}</button>
          </div>
        )}
        <Hint>
          <p>Headings, paragraphs, lists, tables, links and bold, italic and similar formatting come across. Pictures, text boxes, footnotes and comments do not; add figures again with Insert figure.</p>
          <p>Citations from Zotero, EndNote or Mendeley arrive as plain text. Add the papers to References and insert citations to link them. The file is read on your device and saved only as the new document.</p>
        </Hint>
      </div>
    </details>
  );
}
