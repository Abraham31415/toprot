"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bookmark, Download, Trash2 } from "lucide-react";
import { deleteAiNote, saveAiNote, type SaveNoteInput } from "@/app/library/notes-actions";
import { comparisonCsv } from "@/lib/pdf/ai-notes";
import type { VerifiedPaper } from "@/lib/pdf/qa";

const btn = "inline-flex items-center gap-1.5 rounded-md border border-navy/25 bg-white px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt disabled:opacity-50";

/** Saves the answer or comparison as a private note. The server checks its quotes against the PDFs again before saving. */
export function SaveNoteButton({ input }: { input: SaveNoteInput }) {
  const [pending, start] = useTransition();
  const [saved, setSaved] = useState<{ id: string; downgraded: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (saved) return (
    <p role="status" className="text-xs text-teal-ink">
      Saved. <Link className="underline" href={`/library/notes/${saved.id}`}>Open the note</Link>
      {saved.downgraded > 0 ? <span className="block text-amber-800">{saved.downgraded} quote{saved.downgraded === 1 ? " was" : "s were"} no longer found in the PDF text, so the note shows {saved.downgraded === 1 ? "it" : "them"} as not verified.</span> : null}
    </p>
  );
  return (
    <span className="inline-flex flex-col gap-1">
      <button type="button" className={btn} disabled={pending} onClick={() => start(async () => {
        setError(null);
        const r = await saveAiNote(input);
        if ("error" in r) setError(r.error); else setSaved(r);
      })}><Bookmark className="h-3.5 w-3.5" aria-hidden="true" /> {pending ? "Saving..." : "Save as note"}</button>
      {error && <span role="alert" className="text-xs text-red-700">{error}</span>}
    </span>
  );
}

const fileSafe = (t: string) => t.replace(/[^\p{L}\p{N}\s._-]/gu, "").trim().replace(/\s+/g, "_").slice(0, 60) || "comparison";

/** Downloads the comparison as a CSV file; every cell is made safe to open in a spreadsheet. */
export function DownloadCsvButton({ papers, name = "comparison" }: { papers: VerifiedPaper[]; name?: string }) {
  return (
    <button type="button" className={btn} onClick={() => {
      const url = URL.createObjectURL(new Blob([comparisonCsv(papers)], { type: "text/csv;charset=utf-8" }));
      const a = document.createElement("a");
      a.href = url; a.download = `${fileSafe(name)}.csv`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    }}><Download className="h-3.5 w-3.5" aria-hidden="true" /> Download CSV</button>
  );
}

export function DeleteNoteButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col gap-1">
      <button type="button" className={btn} disabled={pending} onClick={() => {
        if (!window.confirm("Delete this saved note? This cannot be undone.")) return;
        start(async () => {
          const r = await deleteAiNote(id);
          if (r.error) setError(r.error); else router.push("/library");
        });
      }}><Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Delete note</button>
      {error && <span role="alert" className="text-xs text-red-700">{error}</span>}
    </span>
  );
}
