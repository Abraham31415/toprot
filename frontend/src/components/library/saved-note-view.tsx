"use client";

import type { AskResult, VerifiedPaper } from "@/lib/pdf/qa";
import { AnswerView, CompareView } from "./grounded-views";
import { DeleteNoteButton, DownloadCsvButton } from "./ai-note-buttons";

/** A saved answer or comparison. Quotes from PDFs linked to a study reference can still be sent to the evidence table. */
export function SavedNoteView({ id, title, content, sendable }: { id: string; title: string; content: AskResult | { papers: VerifiedPaper[] }; sendable: string[] }) {
  const ok = new Set(sendable);
  const canSend = (d: string) => ok.has(d);
  return (
    <>
      {"papers" in content ? <CompareView papers={content.papers} canSend={canSend} /> : <AnswerView result={content} canSend={canSend} />}
      <div className="mt-4 flex flex-wrap items-start gap-2">
        {"papers" in content && <DownloadCsvButton papers={content.papers} name={title} />}
        <DeleteNoteButton id={id} />
      </div>
    </>
  );
}
