"use client";

import { useCallback, useRef } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { PdfPageView, type PageHighlight } from "@/components/library/pdf-page-view";
import { getOriginalUrl } from "@/app/library/actions";
import type { StudyPdf } from "@/lib/review/pdf-passages";

export type PdfView = { pdf: StudyPdf; page: number; quote: string | null };

/**
 * The study's own PDF beside a decision, with the quote the decision rests on highlighted on its page. On a wide screen it sits in the
 * right-hand column and stays in view while the list scrolls; on a phone it opens as a panel over the lower part of the screen, so the
 * decision above it stays visible.
 */
export function PdfBeside({ view, onPage, onClose }: { view: PdfView; onPage: (page: number) => void; onClose: () => void }) {
  const pageRef = useRef<HTMLDivElement>(null);
  const id = view.pdf.id;
  const loadFile = useCallback(() => getOriginalUrl(id), [id]);
  const highlights: PageHighlight[] = view.quote ? [{ id: "quote", quote: view.quote, color: "green", note: null }] : [];
  const pages = Math.max(view.pdf.pages, 1);
  const nav = "rounded-md border border-navy/25 bg-white p-1 text-navy hover:border-cobalt disabled:opacity-40";
  return (
    <aside aria-label="Study PDF" className="fixed inset-x-0 bottom-0 z-40 flex h-[60vh] flex-col rounded-t-lg border border-line bg-white shadow-2xl lg:sticky lg:top-4 lg:z-auto lg:h-[calc(100vh-2rem)] lg:rounded-md lg:shadow-none">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <p className="min-w-0 flex-1 truncate text-xs font-medium text-navy" title={view.pdf.title}>{view.pdf.title}</p>
        <button type="button" aria-label="Previous page" className={nav} disabled={view.page <= 1} onClick={() => onPage(view.page - 1)}><ChevronLeft className="h-4 w-4" aria-hidden="true" /></button>
        <span className="text-xs tabular-nums text-navy/70">Page {view.page} of {pages}</span>
        <button type="button" aria-label="Next page" className={nav} disabled={view.page >= pages} onClick={() => onPage(view.page + 1)}><ChevronRight className="h-4 w-4" aria-hidden="true" /></button>
        <button type="button" aria-label="Close the PDF" className={nav} onClick={onClose}><X className="h-4 w-4" aria-hidden="true" /></button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-2">
        <PdfPageView loadFile={loadFile} page={view.page} highlights={highlights} selectionRef={pageRef} />
      </div>
    </aside>
  );
}

/** Wraps a list and the PDF beside it: two columns on a wide screen, and room below the list on a phone for the panel. */
export function WithPdf({ view, children, pane }: { view: PdfView | null; children: React.ReactNode; pane: React.ReactNode }) {
  if (!view) return <>{children}</>;
  return (
    <div className="pb-[62vh] lg:grid lg:grid-cols-2 lg:items-start lg:gap-4 lg:pb-0">
      <div className="min-w-0">{children}</div>
      {pane}
    </div>
  );
}
