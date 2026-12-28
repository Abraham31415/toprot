"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FileText } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { frameworkPng } from "@/lib/protocol/framework-image";
import { canvasSize } from "@/lib/protocol/framework";
import { addFrameworkFigure, buildProtocolDocument } from "../document-actions";
import { DEFAULT_LAYOUT, cleanLayout } from "@/lib/writing/layout";
import { saveLayout } from "@/components/writing/layout-panel";
import { Hint } from "@/components/ds/hint";

export type ProtocolDocumentLink = { id: string; title: string; words: number };

/**
 * Builds the protocol document and opens it in Writing. Used by this card and by the build button above the live preview, which works
 * at any point, however much of the protocol is filled in.
 */
export function useBuildProtocol(studyId: string, versionId: string) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const build = async (fresh = false) => {
    setBusy(true); setError(null);
    const r = await buildProtocolDocument(studyId, versionId, fresh);
    if (r.error || !r.id) { setBusy(false); setError(r.error ?? "Could not build the protocol document."); return; }
    if (r.titlePage) {
      // The new document's Word and PDF layout: the title page from the protocol, a table of contents and lists of tables and figures.
      saveLayout(r.id, cleanLayout({ ...DEFAULT_LAYOUT, toc: true, lot: true, lof: true, titlePage: r.titlePage }));
    }
    if (r.framework) {
      // The framework's picture is drawn here in the browser, stored in the document's folder, and placed under its heading.
      try {
        const supabase = createClient();
        const { data: { user } } = await supabase.auth.getUser();
        const blob = await frameworkPng(r.framework);
        if (user && blob) {
          const path = `${user.id}/${r.id}/${crypto.randomUUID()}.png`;
          const { error: upErr } = await supabase.storage.from("manuscript-figures").upload(path, blob, { contentType: "image/png", upsert: false });
          if (!upErr) { const size = canvasSize(r.framework); await addFrameworkFigure(studyId, r.id, path, size.width, size.height); }
        }
      } catch { /* The document is built either way; the picture can be added from the framework's Download as an image. */ }
    }
    router.push(`/studies/${studyId}/writing/${r.id}`);
  };
  return { build, busy, error };
}

/**
 * The protocol document step of the builder (reorganisation plan, PR 14): build the full protocol in Writing, edit it there in your own
 * words, and download it as Word or PDF. No supervisor is needed. The same build is offered above the live preview from step 1.
 */
export function ProtocolDocumentCard({ studyId, versionId, readOnly, doc }: { studyId: string; versionId: string; readOnly: boolean; doc: ProtocolDocumentLink | null }) {
  const { build, busy, error } = useBuildProtocol(studyId, versionId);
  const [confirmNew, setConfirmNew] = useState(false);

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-cobalt/40 bg-soft/40 p-4 text-sm">
      <span className="flex items-center gap-2 font-semibold text-navy"><FileText className="h-4 w-4 text-cobalt" aria-hidden="true" />Protocol document</span>
      {doc ? (
        <>
          <p className="text-navy/80">
            <Link href={`/studies/${studyId}/writing/${doc.id}`} className="font-medium text-cobalt underline">Open {doc.title}</Link>
            {doc.words > 0 ? ` (${doc.words.toLocaleString("en-GB")} words)` : ""}
          </p>
          <Hint label="What to do next">
            <p>Rewrite it in your own words there, then download it as Word or PDF from the buttons above the text. Update from protocol brings in later changes and asks before replacing text you edited.</p>
          </Hint>
          {!readOnly && (confirmNew ? (
            <div className="flex flex-wrap items-center gap-2 text-xs text-navy/75">
              <span>A new copy has every heading above; the current one stays in Writing.</span>
              <button type="button" onClick={() => void build(true)} disabled={busy} className="rounded-lg bg-cobalt px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
                {busy ? "Building..." : "Build new copy"}
              </button>
              <button type="button" onClick={() => setConfirmNew(false)} className="text-sm text-navy/65 underline">Cancel</button>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirmNew(true)} className="self-start text-xs font-medium text-navy/70 underline">Build a new copy</button>
          ))}
          {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
        </>
      ) : readOnly ? (
        <p className="text-navy/65">This version has no protocol document.</p>
      ) : (
        <>
          <Hint label="What this builds">
            <p>The full protocol in Writing, from every section: the title page and front matter above, the introduction, your literature review, the methods, references and appendices. You then edit it and download it as Word or PDF.</p>
          </Hint>
          {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
          <button type="button" onClick={() => void build()} disabled={busy} className="self-start rounded-lg bg-cobalt px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
            {busy ? "Building..." : "Build my protocol document"}
          </button>
        </>
      )}
    </div>
  );
}
