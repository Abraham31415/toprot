"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FileText } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { frameworkPng } from "@/lib/protocol/framework-image";
import { canvasSize } from "@/lib/protocol/framework";
import { addFrameworkFigure, buildProtocolDocument } from "../document-actions";

export type ProtocolDocumentLink = { id: string; title: string; words: number };

/**
 * The last step of the protocol builder, on the section row after Ethics (reorganisation plan, PR 14): build the full protocol in Writing, edit it there in your own
 * words, and download it as Word or PDF. No supervisor is needed.
 */
export function ProtocolDocumentCard({ studyId, versionId, readOnly, doc }: { studyId: string; versionId: string; readOnly: boolean; doc: ProtocolDocumentLink | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const build = async () => {
    setBusy(true); setError(null);
    const r = await buildProtocolDocument(studyId, versionId);
    if (r.error || !r.id) { setBusy(false); setError(r.error ?? "Could not build the protocol document."); return; }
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

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-cobalt/40 bg-soft/40 p-4 text-sm">
      <span className="flex items-center gap-2 font-semibold text-navy"><FileText className="h-4 w-4 text-cobalt" aria-hidden="true" />Protocol document</span>
      {doc ? (
        <>
          <p className="text-navy/80">
            <Link href={`/studies/${studyId}/writing/${doc.id}`} className="font-medium text-cobalt underline">Open {doc.title}</Link>
            {doc.words > 0 ? ` (${doc.words.toLocaleString("en-GB")} words)` : ""}
          </p>
          <p className="text-xs text-navy/65">Rewrite it in your own words there, then download it as Word or PDF from its Export menu. Update from protocol brings in later changes and asks before replacing text you edited.</p>
        </>
      ) : readOnly ? (
        <p className="text-navy/65">This version has no protocol document.</p>
      ) : (
        <>
          <p className="text-xs text-navy/70">Builds the full protocol in Writing from everything above: the introduction, your literature review, the methods, references and appendices (consent form, questionnaires, data management plan and analysis plan). You then edit it and download it as Word or PDF.</p>
          {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
          <button type="button" onClick={() => void build()} disabled={busy} className="self-start rounded-lg bg-cobalt px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
            {busy ? "Building..." : "Build my protocol document"}
          </button>
        </>
      )}
    </div>
  );
}
