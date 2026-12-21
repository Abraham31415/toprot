"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronRight, Cloud, FileText, Folder, Search, X } from "lucide-react";
import { cloudAvailable, googlePickerAccess, oneDriveBrowse, oneDriveFileLink } from "@/lib/cloud/actions";
import { acceptedExtensions, extensionAllowed, googleDownload, MAX_CLOUD_FILE_BYTES, type DriveEntry, type GoogleDoc } from "@/lib/cloud/files";

// "From Google Drive" and "From OneDrive" buttons (plan PR 37). Picked files come straight from the provider to this browser and are
// handed to onFiles, so every place that takes an uploaded file (project documents, References, Library, Data Studio) takes them the
// same way. The buttons show only for providers the person has connected.

type GoogleApi = {
  load: (lib: string, cb: () => void) => void;
};
type PickerNS = {
  DocsView: new () => { setIncludeFolders: (v: boolean) => unknown; setSelectFolderEnabled: (v: boolean) => unknown; setMode: (m: unknown) => unknown };
  DocsViewMode: { LIST: unknown };
  PickerBuilder: new () => PickerBuilder;
  Feature: { MULTISELECT_ENABLED: unknown; SUPPORT_DRIVES: unknown };
  Action: { PICKED: string; CANCEL: string };
};
type PickerBuilder = {
  addView: (v: unknown) => PickerBuilder; setOAuthToken: (t: string) => PickerBuilder; setDeveloperKey: (k: string) => PickerBuilder; setAppId: (a: string) => PickerBuilder;
  setCallback: (cb: (d: { action: string; docs?: GoogleDoc[] }) => void) => PickerBuilder; enableFeature: (f: unknown) => PickerBuilder; setOrigin: (o: string) => PickerBuilder;
  setTitle: (t: string) => PickerBuilder; build: () => { setVisible: (v: boolean) => void };
};
declare global { interface Window { gapi?: GoogleApi; google?: { picker?: PickerNS } } }

let pickerReady: Promise<void> | null = null;
function loadPicker(): Promise<void> {
  pickerReady ??= new Promise<void>((resolve, reject) => {
    const done = () => window.gapi!.load("picker", () => resolve());
    if (window.gapi) return done();
    const s = document.createElement("script");
    s.src = "https://apis.google.com/js/api.js";
    s.async = true;
    s.onload = done;
    s.onerror = () => { pickerReady = null; reject(new Error("load")); };
    document.head.appendChild(s);
  });
  return pickerReady;
}

async function asFile(url: string, name: string, mime: string, init?: RequestInit): Promise<File> {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(String(res.status));
  const blob = await res.blob();
  if (blob.size > MAX_CLOUD_FILE_BYTES) throw new Error("size");
  return new File([blob], name, { type: mime || blob.type });
}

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
        {avail.google && <button type="button" className={btn} disabled={busy} onClick={fromGoogle}><Cloud className="h-3.5 w-3.5" aria-hidden="true" /> Google Drive</button>}
        {avail.microsoft && <button type="button" className={btn} disabled={busy} onClick={() => { setError(null); setBrowsing(true); }}><Cloud className="h-3.5 w-3.5" aria-hidden="true" /> OneDrive</button>}
      </div>
      {busy && <p role="status" className="mt-1 text-xs text-navy/60">Fetching...</p>}
      {error && <p role="alert" className="mt-1 text-xs text-red-700">{error}</p>}
      {browsing && <OneDriveDialog exts={exts} multiple={multiple} onClose={() => setBrowsing(false)} onPicked={async (files) => { setBrowsing(false); setBusy(true); try { await deliver(files, "microsoft"); } finally { setBusy(false); } }} onError={setError} />}
    </div>
  );
}

function OneDriveDialog({ exts, multiple, onClose, onPicked, onError }: {
  exts: string[] | null; multiple: boolean; onClose: () => void; onPicked: (files: File[]) => void | Promise<void>; onError: (e: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [trail, setTrail] = useState<{ id: string | null; name: string }[]>([{ id: null, name: "OneDrive" }]);
  const [entries, setEntries] = useState<DriveEntry[] | null>(null);
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<DriveEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const here = trail[trail.length - 1];

  useEffect(() => { ref.current?.showModal(); }, []);
  const apply = (r: Awaited<ReturnType<typeof oneDriveBrowse>>) => { if ("error" in r) { setMsg(r.error); setEntries([]); } else { setMsg(null); setEntries(r.entries); } };
  const load = async (folder: string | null, q?: string) => { setEntries(null); setMsg(null); apply(await oneDriveBrowse(folder, q)); };
  useEffect(() => {
    let live = true;
    oneDriveBrowse(here.id).then((r) => { if (live) apply(r); }).catch(() => { if (live) apply({ error: "OneDrive could not be read. Try again." }); });
    return () => { live = false; };
  }, [here.id]);
  const go = (next: { id: string | null; name: string }[]) => { setEntries(null); setTrail(next); };

  const toggle = (e: DriveEntry) => setChosen((c) => c.some((x) => x.id === e.id) ? c.filter((x) => x.id !== e.id) : multiple ? [...c, e].slice(0, 20) : [e]);
  const fetchChosen = async () => {
    setBusy(true);
    try {
      const files: File[] = [];
      for (const e of chosen) {
        const link = await oneDriveFileLink(e.id);
        if ("error" in link) { onError(link.error); continue; }
        files.push(await asFile(link.url, link.name, link.mime));
      }
      await onPicked(files);
    } catch { onError("The file could not be fetched from OneDrive. Try again."); onClose(); }
    finally { setBusy(false); }
  };

  return (
    <dialog ref={ref} onClose={onClose} onCancel={onClose} aria-labelledby="onedrive-title" className="w-[min(36rem,calc(100vw-1rem))] rounded-lg border border-line p-0 shadow-xl backdrop:bg-navy/40">
      <div className="flex max-h-[80vh] flex-col">
        <div className="flex items-center justify-between gap-2 border-b border-line p-3">
          <h2 id="onedrive-title" className="text-base font-semibold text-navy">Choose from OneDrive</h2>
          <button type="button" onClick={onClose} className="rounded p-1 text-navy/60 hover:bg-hover" aria-label="Close"><X className="h-4 w-4" aria-hidden="true" /></button>
        </div>
        <form className="flex gap-2 border-b border-line p-3" onSubmit={(e) => { e.preventDefault(); if (query.trim()) void load(null, query); }}>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search your OneDrive" aria-label="Search your OneDrive" maxLength={100} className="min-w-0 flex-1 rounded-md border border-line px-2 py-1.5 text-sm" />
          <button type="submit" className={btn}><Search className="h-3.5 w-3.5" aria-hidden="true" /> Search</button>
        </form>
        <nav aria-label="Folder" className="flex flex-wrap items-center gap-1 px-3 pt-2 text-xs text-navy/70">
          {trail.map((t, i) => (
            <span key={`${t.id}-${i}`} className="flex items-center gap-1">
              {i > 0 && <ChevronRight className="h-3 w-3" aria-hidden="true" />}
              <button type="button" className="underline-offset-2 hover:underline" onClick={() => { setQuery(""); if (i === trail.length - 1) void load(t.id); else go(trail.slice(0, i + 1)); }}>{t.name}</button>
            </span>
          ))}
        </nav>
        <ul className="min-h-40 flex-1 overflow-y-auto p-2">
          {entries === null && <li className="p-2 text-sm text-navy/60">Loading...</li>}
          {msg && <li className="p-2 text-sm text-red-700">{msg}</li>}
          {entries?.length === 0 && !msg && <li className="p-2 text-sm text-navy/60">Nothing here.</li>}
          {entries?.map((e) => {
            const ok = e.folder || (extensionAllowed(e.name, exts) && e.size <= 25 * 1024 * 1024);
            const on = chosen.some((x) => x.id === e.id);
            return (
              <li key={e.id}>
                <button type="button" disabled={!ok} onClick={() => (e.folder ? go([...trail, { id: e.id, name: e.name }]) : toggle(e))}
                  className={`flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm ${on ? "bg-cobalt/10" : "hover:bg-hover"} disabled:opacity-40`} aria-pressed={e.folder ? undefined : on}>
                  {e.folder ? <Folder className="h-4 w-4 flex-none text-navy/60" aria-hidden="true" /> : <FileText className="h-4 w-4 flex-none text-navy/60" aria-hidden="true" />}
                  <span className="min-w-0 flex-1 truncate">{e.name}</span>
                  {!e.folder && <span className="flex-none text-xs text-navy/50">{e.size > 1048576 ? `${(e.size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(e.size / 1024))} KB`}</span>}
                </button>
              </li>
            );
          })}
        </ul>
        <div className="flex items-center justify-between gap-2 border-t border-line p-3">
          <span className="text-xs text-navy/60">{chosen.length ? `${chosen.length} chosen` : multiple ? "Tap files to choose them" : "Tap a file to choose it"}</span>
          <button type="button" disabled={!chosen.length || busy} onClick={fetchChosen} className="rounded-md bg-navy px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">{busy ? "Fetching..." : "Use"}</button>
        </div>
      </div>
    </dialog>
  );
}

