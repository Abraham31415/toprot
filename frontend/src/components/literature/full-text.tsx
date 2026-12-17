"use client";

import { useState } from "react";
import Link from "next/link";
import { FileCheck, FileDown, Landmark, LockOpen, Search } from "lucide-react";
import { copyLabel, proxiedLink, type FreeCopy } from "@/lib/literature/fulltext";
import { savePdfFromDoi } from "@/app/library/actions";

const btn = "inline-flex items-center gap-1.5 rounded-md border border-navy/25 px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt disabled:opacity-50";

/**
 * Full text for one paper with a DOI: "Open via my library" when the user has set a library link, a lookup for a free copy
 * when no source reported one, and "Save PDF to library" (signed-in users), which has the server look the free copy up again
 * and download it, so only an address the lookup returned is ever fetched.
 */
export function FullText({ doi, hasFreeCopy, proxyPrefix, canSave, studyId, referenceId, savedPdfId = null, compact = false }: {
  doi: string; hasFreeCopy: boolean; proxyPrefix?: string | null; canSave: boolean; studyId?: string | null; referenceId?: string | null;
  /** A PDF of this paper already in the user's library: shown as a link instead of the save button. */
  savedPdfId?: string | null; compact?: boolean;
}) {
  const [copies, setCopies] = useState<FreeCopy[] | null | "loading">(null);
  const [lookupError, setLookupError] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<{ ok: boolean; text: string; id?: string } | null>(null);
  const viaLibrary = proxyPrefix ? proxiedLink(proxyPrefix, doi) : null;
  const pdfs = Array.isArray(copies) ? copies.filter((c) => c.pdfUrl) : [];

  async function find() {
    setCopies("loading"); setLookupError("");
    try {
      const res = await fetch(`/api/literature/fulltext?doi=${encodeURIComponent(doi)}`);
      const data = await res.json();
      if (!res.ok) { setLookupError(data.error ?? "The lookup failed."); setCopies(null); return; }
      setCopies(Array.isArray(data.copies) ? (data.copies as FreeCopy[]) : []);
    } catch { setLookupError("Could not reach the server. Try again."); setCopies(null); }
  }

  async function save() {
    setSaving(true); setSaved(null);
    try {
      const r = await savePdfFromDoi(doi, { studyId: studyId ?? null, referenceId: referenceId ?? null });
      setSaved(r.ok ? { ok: true, text: r.note ? `Saved to your PDF library. ${r.note}` : "Saved to your PDF library.", id: r.id } : { ok: false, text: r.error, id: r.duplicateOf });
    } catch { setSaved({ ok: false, text: "Could not reach the server. Try again." }); }
    setSaving(false);
  }

  const canTrySave = canSave && !savedPdfId && (hasFreeCopy || pdfs.length > 0);
  return (
    <>
      {viaLibrary && <a href={viaLibrary} target="_blank" rel="noopener noreferrer" className={btn}><Landmark className="h-3.5 w-3.5" aria-hidden="true" /> Open via my library</a>}
      {!savedPdfId && !hasFreeCopy && copies === null && <button type="button" className={btn} onClick={() => void find()}><Search className="h-3.5 w-3.5" aria-hidden="true" /> Find free full text</button>}
      {copies === "loading" && <span className="text-xs text-navy/60">Looking for a free copy...</span>}
      {Array.isArray(copies) && !copies.length && <span className="text-xs text-navy/60">No free copy found.</span>}
      {Array.isArray(copies) && copies.slice(0, compact ? 1 : 2).map((c) => (
        <a key={c.url + (c.pdfUrl ?? "")} href={c.pdfUrl ?? c.url} target="_blank" rel="noopener noreferrer" className={`${btn} border-teal text-teal-ink`}><LockOpen className="h-3.5 w-3.5" aria-hidden="true" /> {copyLabel(c)}</a>
      ))}
      {lookupError && <span className="text-xs text-red-700">{lookupError}</span>}
      {savedPdfId && <Link href={`/library/${savedPdfId}`} className={`${btn} border-teal text-teal-ink`}><FileCheck className="h-3.5 w-3.5" aria-hidden="true" /> PDF in your library</Link>}
      {canTrySave && !saved?.ok && <button type="button" className={btn} disabled={saving} onClick={() => void save()}><FileDown className="h-3.5 w-3.5" aria-hidden="true" /> {saving ? "Saving PDF..." : "Save PDF to library"}</button>}
      {saved && (
        <span role="status" className={`text-xs ${saved.ok ? "text-teal-ink" : "text-red-700"}`}>
          {saved.text}{saved.id && <> <Link href={`/library/${saved.id}`} className="text-cobalt underline">Open it</Link></>}
        </span>
      )}
    </>
  );
}
