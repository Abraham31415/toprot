"use client";

import { useEffect, useState } from "react";
import { cloudAvailable, googlePickerAccess } from "@/lib/cloud/actions";
import { loadPicker } from "./google-picker";
import { asFile, OneDriveDialog } from "./onedrive-dialog";
import { GoogleDriveIcon, OneDriveIcon } from "./provider-icon";
import { acceptedExtensions, extensionAllowed, googleDownload, MAX_CLOUD_FILE_BYTES } from "@/lib/cloud/files";

// "From Google Drive" and "From OneDrive" buttons (plan PR 37). Picked files come straight from the provider to this browser and are
// handed to onFiles, so every place that takes an uploaded file (project documents, References, Library, Data Studio) takes them the
// same way. The buttons show only for providers the person has connected.

const btn = "inline-flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1.5 text-xs font-medium text-navy hover:bg-hover disabled:opacity-50";

export function CloudPickButtons({ accept, multiple = false, onFiles, className = "" }: {
  accept?: string; multiple?: boolean; onFiles: (files: File[], source: "google" | "microsoft") => void | Promise<void>; className?: string;
}) {
  const [avail, setAvail] = useState<{ google: boolean; microsoft: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [browsing, setBrowsing] = useState(false);
  const exts = acceptedExtensions(accept);

  useEffect(() => { let live = true; cloudAvailable().then((a) => { if (live) setAvail(a); }).catch(() => {}); return () => { live = false; }; }, []);
  if (!avail || (!avail.google && !avail.microsoft)) return null;

  const deliver = async (files: File[], source: "google" | "microsoft") => { if (files.length) await onFiles(files, source); };

  const fromGoogle = async () => {
    setError(null); setBusy(true);
    try {
      const access = await googlePickerAccess();
      if ("error" in access) { setError(access.error); return; }
      await loadPicker();
      const p = window.google?.picker;
      if (!p) { setError("Google Drive could not be opened."); return; }
      const view = new p.DocsView();
      view.setIncludeFolders(true); view.setSelectFolderEnabled(false); view.setMode(p.DocsViewMode.LIST);
      let builder = new p.PickerBuilder().addView(view).setOAuthToken(access.token).setDeveloperKey(access.apiKey).setAppId(access.appId)
        .setOrigin(window.location.origin).setTitle("Choose from Google Drive").enableFeature(p.Feature.SUPPORT_DRIVES);
      if (multiple) builder = builder.enableFeature(p.Feature.MULTISELECT_ENABLED);
      builder.setCallback(async (d) => {
        if (d.action !== p.Action.PICKED || !d.docs?.length) return;
        setBusy(true);
        try {
          const files: File[] = [];
          for (const doc of d.docs.slice(0, multiple ? 20 : 1)) {
            const dl = googleDownload(doc);
            if (!extensionAllowed(dl.name, exts)) { setError(`${doc.name} is not a type this place takes.`); continue; }
            if ((doc.sizeBytes ?? 0) > MAX_CLOUD_FILE_BYTES) { setError(`${doc.name} is larger than 25 MB.`); continue; }
            files.push(await asFile(dl.url, dl.name, dl.mime, { headers: { Authorization: `Bearer ${access.token}` } }));
          }
          await deliver(files, "google");
        } catch (e) {
          setError((e as Error).message === "size" ? "That file is larger than 25 MB." : "The file could not be fetched from Google Drive. Try again.");
        } finally { setBusy(false); }
      }).build().setVisible(true);
    } catch { setError("Google Drive could not be opened. Try again."); }
    finally { setBusy(false); }
  };

  return (
    <div className={className}>
      <div className="flex flex-wrap gap-2">
        {avail.google && <button type="button" className={btn} disabled={busy} onClick={fromGoogle} title="Choose from Google Drive"><GoogleDriveIcon size={14} /> Google Drive</button>}
        {avail.microsoft && <button type="button" className={btn} disabled={busy} onClick={() => { setError(null); setBrowsing(true); }}><OneDriveIcon size={14} /> OneDrive</button>}
      </div>
      {busy && <p role="status" className="mt-1 text-xs text-navy/60">Fetching...</p>}
      {error && <p role="alert" className="mt-1 text-xs text-red-700">{error}</p>}
      {browsing && <OneDriveDialog exts={exts} multiple={multiple} onClose={() => setBrowsing(false)} mode="files" onPicked={async (files) => { setBrowsing(false); setBusy(true); try { await deliver(files, "microsoft"); } finally { setBusy(false); } }} onError={setError} />}
    </div>
  );
}
