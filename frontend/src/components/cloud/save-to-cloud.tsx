"use client";

import { useEffect, useRef, useState } from "react";
import { CloudUpload, X } from "lucide-react";
import { cloudAvailable, googlePickerAccess, oneDriveUploadSession } from "@/lib/cloud/actions";
import { GOOGLE_CONVERT, GOOGLE_FOLDER_MIME, GOOGLE_UPLOAD_URL, googleMultipart, MAX_CLOUD_FILE_BYTES, uploadRanges } from "@/lib/cloud/files";
import { loadPicker } from "./google-picker";
import { OneDriveDialog } from "./onedrive-dialog";
import { GoogleDriveIcon, OneDriveIcon } from "./provider-icon";

// "Save to Drive or OneDrive" beside an export (plan PR 39). The file is built in this browser exactly as for a download, then sent
// straight to the person's own Google Drive or OneDrive folder. Google users can turn Word and Excel files into Google Docs and Sheets.

type Made = { blob: Blob; name: string };
type Saved = { provider: "google" | "microsoft"; name: string; url: string | null; id: string | null };

const btn = "inline-flex items-center gap-1.5 rounded-md border border-navy/25 px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt disabled:opacity-50";

export function SaveToCloud({ make, convert, label = "Save to cloud", className = "", onLink }: {
  /** Builds the file, as the download would. Return null to stop (the caller shows why). */
  make: () => Promise<Made | null>;
  /** What a Google user may convert the file to. */
  convert?: "document" | "spreadsheet";
  label?: string; className?: string;
  /** Offers "Keep this copy in step" and is called with the saved file when it is ticked. */
  onLink?: (file: { provider: "google" | "microsoft"; id: string }) => Promise<string | null>;
}) {
  const [avail, setAvail] = useState<{ google: boolean; microsoft: boolean } | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toGoogleFormat, setToGoogleFormat] = useState(false);
  const [keepLinked, setKeepLinked] = useState(true);
  const [folder, setFolder] = useState<{ provider: "google" | "microsoft"; id: string | null; name: string } | null>(null);
  const [browsing, setBrowsing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<Saved | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => { let live = true; cloudAvailable().then((a) => { if (live) setAvail(a); }).catch(() => {}); return () => { live = false; }; }, []);
  if (!avail || (!avail.google && !avail.microsoft)) return null;

  const provider = folder?.provider ?? (avail.google ? "google" : "microsoft");

  const chooseGoogleFolder = async () => {
    setError(null);
    const access = await googlePickerAccess();
    if ("error" in access) { setError(access.error); return; }
    try {
      await loadPicker();
      const p = window.google?.picker;
      if (!p) throw new Error("picker");
      const view = new p.DocsView(p.ViewId.FOLDERS);
      view.setIncludeFolders(true); view.setSelectFolderEnabled(true); view.setMimeTypes(GOOGLE_FOLDER_MIME);
      new p.PickerBuilder().addView(view).setOAuthToken(access.token).setDeveloperKey(access.apiKey).setAppId(access.appId)
        .setOrigin(window.location.origin).setTitle("Choose a folder").enableFeature(p.Feature.SUPPORT_DRIVES)
        .setCallback((d) => { if (d.action === p.Action.PICKED && d.docs?.[0]) setFolder({ provider: "google", id: d.docs[0].id, name: d.docs[0].name }); })
        .build().setVisible(true);
    } catch { setError("Google Drive could not be opened. Try again."); }
  };

  const done = async (s: Saved) => {
    setSaved(s);
    if (onLink && keepLinked && s.id) { const e = await onLink({ provider: s.provider, id: s.id }); if (e) setError(e); }
  };

  const save = async () => {
    setBusy(true); setError(null); setSaved(null);
    try {
      const made = await make();
      if (!made) return;
      if (made.blob.size > MAX_CLOUD_FILE_BYTES) { setError("That file is larger than 25 MB."); return; }
      if (provider === "google") {
        const access = await googlePickerAccess();
        if ("error" in access) { setError(access.error); return; }
        const convertTo = toGoogleFormat && convert ? GOOGLE_CONVERT[convert] : undefined;
        const name = convertTo ? made.name.replace(/\.(docx|xlsx|csv)$/i, "") : made.name;
        const boundary = `toprot${Math.random().toString(36).slice(2)}`;
        const body = googleMultipart({ name, ...(folder?.provider === "google" && folder.id ? { parents: [folder.id] } : {}), ...(convertTo ? { mimeType: convertTo } : {}) }, made.blob, boundary);
        const res = await fetch(GOOGLE_UPLOAD_URL, { method: "POST", headers: { Authorization: `Bearer ${access.token}`, "Content-Type": body.type }, body });
        if (!res.ok) { setError(res.status === 403 || res.status === 404 ? "Google Drive did not let ToProt save in that folder. Choose the folder again, or save in My Drive." : "Google Drive did not accept the file. Try again."); return; }
        const j = (await res.json()) as { id?: string; name?: string; webViewLink?: string };
        await done({ provider, name: j.name ?? name, url: typeof j.webViewLink === "string" && j.webViewLink.startsWith("https://") ? j.webViewLink : null, id: j.id ?? null });
      } else {
        const session = await oneDriveUploadSession(folder?.provider === "microsoft" ? folder.id : null, made.name);
        if ("error" in session) { setError(session.error); return; }
        let last: Response | null = null;
        const size = made.blob.size;
        for (const [from, to] of uploadRanges(size)) {
          last = await fetch(session.uploadUrl, { method: "PUT", headers: { "Content-Range": `bytes ${from}-${to}/${size}` }, body: made.blob.slice(from, to + 1) });
          if (!last.ok) { setError("OneDrive did not accept the file. Try again."); return; }
        }
        const j = last ? ((await last.json().catch(() => ({}))) as { id?: string; name?: string; webUrl?: string }) : {};
        await done({ provider, name: j.name ?? made.name, url: typeof j.webUrl === "string" && j.webUrl.startsWith("https://") ? j.webUrl : null, id: j.id ?? null });
      }
    } catch { setError("The file could not be saved. Try again."); }
    finally { setBusy(false); }
  };

  return (
    <div className={`relative ${className}`} ref={box}>
      <button type="button" className={btn} aria-expanded={open} onClick={() => { setOpen((v) => !v); setSaved(null); setError(null); }}><CloudUpload className="h-3.5 w-3.5" aria-hidden="true" /> {label}</button>
      {open && (
        <div className="absolute right-0 z-20 mt-1 w-[min(20rem,calc(100vw-2rem))] rounded-md border border-line bg-white p-3 text-sm shadow-lg">
          <div className="flex items-center justify-between">
            <p className="font-medium text-navy">Save a copy to</p>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="rounded p-1 text-navy/60 hover:bg-hover"><X className="h-4 w-4" aria-hidden="true" /></button>
          </div>
          <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label="Where to save">
            {avail.google && <button type="button" role="radio" aria-checked={provider === "google"} title="Save to Google Drive" className={`${btn} ${provider === "google" ? "border-cobalt bg-cobalt/10" : ""}`} onClick={() => setFolder({ provider: "google", id: null, name: "My Drive" })}><GoogleDriveIcon size={14} /> Google Drive</button>}
            {avail.microsoft && <button type="button" role="radio" aria-checked={provider === "microsoft"} className={`${btn} ${provider === "microsoft" ? "border-cobalt bg-cobalt/10" : ""}`} onClick={() => setFolder({ provider: "microsoft", id: null, name: "OneDrive" })}><OneDriveIcon size={14} /> OneDrive</button>}
          </div>
          <p className="mt-2 text-xs text-navy/70">
            Folder: <span className="font-medium text-navy">{folder?.provider === provider ? folder.name : provider === "google" ? "My Drive" : "OneDrive"}</span>{" "}
            <button type="button" className="text-cobalt underline" onClick={() => (provider === "google" ? void chooseGoogleFolder() : setBrowsing(true))}>Change</button>
          </p>
          {provider === "google" && convert && (
            <label className="mt-2 flex items-center gap-2 text-xs text-navy">
              <input type="checkbox" checked={toGoogleFormat} onChange={(e) => setToGoogleFormat(e.target.checked)} />
              Convert to {convert === "document" ? "Google Docs" : "Google Sheets"}
            </label>
          )}
          {onLink && (
            <label className="mt-2 flex items-center gap-2 text-xs text-navy">
              <input type="checkbox" checked={keepLinked} onChange={(e) => setKeepLinked(e.target.checked)} />
              Keep this copy in step (ToProt tells you when either side changes)
            </label>
          )}
          <button type="button" disabled={busy} onClick={() => void save()} className="mt-3 w-full rounded-md bg-cobalt px-3 py-2 text-sm font-medium text-white hover:bg-cobalt-dark disabled:opacity-50">{busy ? "Saving..." : "Save"}</button>
          <div role="status" aria-live="polite" className="empty:hidden">
            {error && <p className="mt-2 text-xs text-red-700">{error}</p>}
            {saved && <p className="mt-2 text-xs text-navy/80">Saved as {saved.name}.{saved.url && <> <a href={saved.url} target="_blank" rel="noreferrer" className="text-cobalt underline">Open it</a></>}</p>}
          </div>
        </div>
      )}
      {browsing && <OneDriveDialog mode="folder" onClose={() => setBrowsing(false)} onFolder={(f) => { setFolder({ provider: "microsoft", id: f.id, name: f.name }); setBrowsing(false); }} onError={setError} />}
    </div>
  );
}
