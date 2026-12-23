"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Download, FileText, Trash2, Upload } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { CloudPickButtons } from "@/components/cloud/cloud-pick";
import { formatSize, PROJECT_DOC_ACCEPT } from "@/lib/cloud/documents";
import { documentDownloadUrl } from "@/app/teams/actions";
import { deleteProjectDocument, finalizeProjectDocument, projectDocumentUrl, registerProjectDocument } from "./actions";

export type ProjectDoc = { id: string; name: string; mime: string; size_bytes: number; source: "upload" | "google" | "microsoft" | "team"; uploaded_by: string | null; created_at: string };
const FROM: Record<ProjectDoc["source"], string> = { upload: "", google: " From Google Drive.", microsoft: " From OneDrive.", team: " Team file." };
type UploadSource = Exclude<ProjectDoc["source"], "team">;
const btn = "inline-flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1.5 text-xs font-medium text-navy hover:bg-hover disabled:opacity-50";

export function DocumentsPanel({ studyId, userId, canUpload, isOwner, docs, names }: {
  studyId: string; userId: string; canUpload: boolean; isOwner: boolean; docs: ProjectDoc[]; names: Record<string, string>;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ error?: string; ok?: string } | null>(null);
  const [pending, start] = useTransition();

  async function upload(files: File[], source: UploadSource) {
    setBusy(true); setNotice(null);
    let done = 0;
    try {
      for (const file of files) {
        const reg = await registerProjectDocument(studyId, file.name, file.size, source, null);
        if (reg.error || !reg.id || !reg.path) { setNotice({ error: `${file.name}: ${reg.error ?? "could not start the upload."}` }); continue; }
        // The file goes straight to private storage under the person's own session; storage rules allow only this pending upload.
        const { error } = await createClient().storage.from("project-documents").upload(reg.path, file, { contentType: reg.mime, upsert: false });
        if (error) { setNotice({ error: `${file.name}: the upload failed. Try again.` }); continue; }
        const fin = await finalizeProjectDocument(studyId, reg.id);
        if (fin.error) { setNotice({ error: `${file.name}: ${fin.error}` }); continue; }
        done++;
      }
      if (done) { setNotice((n) => n?.error ? n : { ok: done === 1 ? "Added." : `Added ${done} documents.` }); router.refresh(); }
    } finally { setBusy(false); }
  }

  const open = (d: ProjectDoc) => start(async () => { const r = d.source === "team" ? await documentDownloadUrl(d.id) : await projectDocumentUrl(d.id); if (r.url) window.open(r.url, "_blank", "noopener"); else setNotice({ error: r.error }); });
  const remove = (d: ProjectDoc) => { if (confirm(`Delete ${d.name}? This cannot be undone.`)) start(async () => { const r = await deleteProjectDocument(studyId, d.id); setNotice(r.error ? r : { ok: "Deleted." }); if (!r.error) router.refresh(); }); };

  return (
    <div className="flex flex-col gap-4">
      {canUpload && (
        <div className="rounded-lg border border-line bg-white p-3">
          <div className="flex flex-wrap items-center gap-2">
            <label className={`${btn} cursor-pointer`}><Upload className="h-3.5 w-3.5" aria-hidden="true" /> {busy ? "Adding..." : "From this device"}
              <input type="file" multiple accept={PROJECT_DOC_ACCEPT} className="sr-only" disabled={busy} onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; if (f.length) void upload(f, "upload"); }} />
            </label>
            <CloudPickButtons accept={PROJECT_DOC_ACCEPT} multiple onFiles={(files, source) => upload(files, source)} />
          </div>
        </div>
      )}
      <div role="status" aria-live="polite" className="empty:hidden">
        {notice?.error && <p className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">{notice.error}</p>}
        {notice?.ok && !notice.error && <p className="text-sm text-navy/70">{notice.ok}</p>}
      </div>
      {docs.length === 0 ? <p className="text-sm text-navy/60">No documents yet.</p> : (
        <ul className="divide-y divide-line rounded-lg border border-line bg-white">
          {docs.map((d) => (
            <li key={`${d.source}-${d.id}`} className="flex flex-wrap items-center justify-between gap-2 p-3">
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 text-sm font-medium text-navy"><FileText className="h-4 w-4 flex-none text-navy/50" aria-hidden="true" /><span className="truncate">{d.name}</span></p>
                <p className="text-xs text-navy/60">{formatSize(d.size_bytes)}. {d.uploaded_by ? names[d.uploaded_by] ?? "Someone" : "Former member"}, {new Date(d.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}.{FROM[d.source]}</p>
              </div>
              <div className="flex gap-1">
                <button type="button" className={btn} disabled={pending} onClick={() => open(d)} aria-label={`Download ${d.name}`}><Download className="h-3.5 w-3.5" aria-hidden="true" /> Download</button>
                {canUpload && d.source !== "team" && (d.uploaded_by === userId || isOwner) && <button type="button" disabled={pending} onClick={() => remove(d)} aria-label={`Delete ${d.name}`} className="rounded-md p-2 text-navy/60 hover:bg-hover hover:text-red-700"><Trash2 className="h-4 w-4" aria-hidden="true" /></button>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
