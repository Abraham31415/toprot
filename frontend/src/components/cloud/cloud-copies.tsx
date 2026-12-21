"use client";

import { useCallback, useEffect, useState } from "react";
import { Cloud } from "lucide-react";
import { createManuscriptFromWord } from "@/app/studies/[id]/writing/actions";
import { bringInCloudVersion, cloudCopies, cloudSource, markCloudSynced, moveCloudLink, replaceTarget, unlinkCloudCopy, type CloudCopy } from "@/app/studies/[id]/writing/cloud-actions";
import { uploadRanges } from "@/lib/cloud/files";
import { docxToDoc } from "@/lib/writing/docx-import";
import { PROVIDER_NAME } from "@/lib/cloud/providers";

// The document's linked cloud copies and where each stands (plan PR 40). When one side changed the person chooses: replace the cloud
// copy, bring the cloud version in (what ToProt held is kept in History), or keep both (the cloud version becomes a new document).

const STATE: Record<CloudCopy["state"], string> = {
  same: "in step", toprot: "changed here", cloud: "changed in the cloud copy", both: "changed in both places", gone: "no longer there", unknown: "could not be checked",
};
const btn = "rounded-md border border-navy/25 px-2 py-1 text-xs font-medium text-navy hover:border-cobalt disabled:opacity-50";

export function CloudCopies({ studyId, manuscriptId, title, makeDocx, reload, beforeSync, refreshKey = 0 }: {
  studyId: string; manuscriptId: string; title: string;
  makeDocx: () => Promise<{ blob: Blob; name: string } | null>;
  /** Loads the saved document into the editor after a bring-in. */
  reload: () => Promise<void>;
  /** Saves the editor first, so the copy compared is what is on screen. */
  beforeSync: () => Promise<void>;
  refreshKey?: number;
}) {
  const [copies, setCopies] = useState<CloudCopy[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ error?: string; ok?: string } | null>(null);

  const check = useCallback(async () => {
    const r = await cloudCopies(studyId, manuscriptId);
    setCopies("error" in r ? [] : r.copies);
  }, [studyId, manuscriptId]);
  useEffect(() => { let live = true; cloudCopies(studyId, manuscriptId).then((r) => { if (live) setCopies("error" in r ? [] : r.copies); }).catch(() => {}); return () => { live = false; }; }, [studyId, manuscriptId, refreshKey]);
  if (!copies?.length) return null;

  const run = async (id: string, fn: () => Promise<string | null>, ok: string) => {
    setBusy(id); setMsg(null);
    try { const e = await fn(); setMsg(e ? { error: e } : { ok }); await check(); }
    catch { setMsg({ error: "That did not work. Try again." }); }
    finally { setBusy(null); }
  };

  const replace = (c: CloudCopy) => run(c.id, async () => {
    if (c.state === "cloud" || c.state === "both") { if (!confirm(`Replace the copy in ${PROVIDER_NAME[c.provider]}? Its own changes will be overwritten there (${PROVIDER_NAME[c.provider]} keeps earlier versions in its version history).`)) return null; }
    await beforeSync();
    const made = await makeDocx();
    if (!made) return "The Word file could not be made.";
    const t = await replaceTarget(studyId, manuscriptId, c.id);
    if ("error" in t) return t.error;
    if (t.provider === "google") {
      const res = await fetch(`https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(t.fileId)}?uploadType=media&supportsAllDrives=true`, { method: "PATCH", headers: { Authorization: `Bearer ${t.token}`, "Content-Type": made.blob.type || "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }, body: made.blob });
      if (!res.ok) return "Google Drive did not accept the file. Try again.";
    } else {
      for (const [from, to] of uploadRanges(made.blob.size)) {
        const res = await fetch(t.uploadUrl, { method: "PUT", headers: { "Content-Range": `bytes ${from}-${to}/${made.blob.size}` }, body: made.blob.slice(from, to + 1) });
        if (!res.ok) return "OneDrive did not accept the file. Try again.";
      }
    }
    const m = await markCloudSynced(studyId, manuscriptId, c.id);
    return m.error ?? null;
  }, "The cloud copy now matches this document.");

  const fetchCloud = async (c: CloudCopy) => {
    const src = await cloudSource(studyId, manuscriptId, c.id);
    if ("error" in src) throw new Error(src.error);
    const res = await fetch(src.url, src.token ? { headers: { Authorization: `Bearer ${src.token}` } } : undefined);
    if (!res.ok) throw new Error("The cloud version could not be fetched.");
    return docxToDoc(new Uint8Array(await res.arrayBuffer()));
  };

  const bringIn = (c: CloudCopy) => run(c.id, async () => {
    if (!confirm("Bring the cloud version in? This document will be replaced by it. What it holds now is kept in History, so you can go back.")) return null;
    await beforeSync();
    let read;
    try { read = await fetchCloud(c); } catch (e) { return (e as Error).message; }
    const r = await bringInCloudVersion(studyId, manuscriptId, c.id, title, read.doc);
    if (r.error) return r.error;
    await reload();
    return null;
  }, "This document now holds the cloud version. The earlier text is in History.");

  const keepBoth = (c: CloudCopy) => run(c.id, async () => {
    let read;
    try { read = await fetchCloud(c); } catch (e) { return (e as Error).message; }
    const made = await createManuscriptFromWord(studyId, `${title} (${PROVIDER_NAME[c.provider]} version)`.slice(0, 200), read.doc);
    if (made.error || !made.id) return made.error ?? "Could not create the document.";
    // The cloud copy now belongs to the new document; this one can be saved to the cloud again on its own.
    const m = await moveCloudLink(studyId, manuscriptId, c.id, made.id);
    return m.error ?? null;
  }, `Kept both: the cloud version is now a separate document in Writing, linked to the cloud copy.`);

  const unlink = (c: CloudCopy) => run(c.id, async () => { const r = await unlinkCloudCopy(studyId, manuscriptId, c.id); return r.error ?? null; }, "Unlinked. The file stays in your cloud storage.");

  return (
    <div className="mt-2 rounded-md border border-line bg-white p-2 text-xs">
      <ul className="space-y-1.5">
        {copies.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-2">
            <Cloud className="h-3.5 w-3.5 flex-none text-navy/50" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">
              {c.webUrl ? <a href={c.webUrl} target="_blank" rel="noreferrer" className="text-cobalt underline">{c.name || PROVIDER_NAME[c.provider]}</a> : c.name || PROVIDER_NAME[c.provider]}
              <span className={c.state === "same" ? "text-navy/60" : "font-medium text-amber-800"}> · {STATE[c.state]}</span>
            </span>
            {(c.state === "toprot" || c.state === "both") && <button type="button" className={btn} disabled={!!busy} onClick={() => void replace(c)}>Update cloud copy</button>}
            {(c.state === "cloud" || c.state === "both") && <button type="button" className={btn} disabled={!!busy} onClick={() => void bringIn(c)}>Bring it in</button>}
            {(c.state === "cloud" || c.state === "both") && <button type="button" className={btn} disabled={!!busy} onClick={() => void keepBoth(c)}>Keep both</button>}
            {(c.state === "gone" || c.state === "same") && <button type="button" className="text-navy/60 underline" disabled={!!busy} onClick={() => void unlink(c)}>Unlink</button>}
          </li>
        ))}
      </ul>
      <div role="status" aria-live="polite" className="empty:hidden">
        {busy && <p className="mt-1 text-navy/60">Working...</p>}
        {msg?.error && <p className="mt-1 text-red-700">{msg.error}</p>}
        {msg?.ok && <p className="mt-1 text-navy/70">{msg.ok}</p>}
      </div>
    </div>
  );
}

