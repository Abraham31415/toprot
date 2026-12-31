"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronRight, FileText, Folder, Search, X } from "lucide-react";
import { oneDriveBrowse, oneDriveFileLink } from "@/lib/cloud/actions";
import { extensionAllowed, MAX_CLOUD_FILE_BYTES, type DriveEntry } from "@/lib/cloud/files";
import { OneDriveIcon } from "./provider-icon";

// The OneDrive browser (plan PRs 37 and 39): choose files to bring in, or a folder to save into.

const btn = "inline-flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1.5 text-xs font-medium text-navy hover:bg-hover disabled:opacity-50";

export async function asFile(url: string, name: string, mime: string, init?: RequestInit): Promise<File> {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(String(res.status));
  const blob = await res.blob();
  if (blob.size > MAX_CLOUD_FILE_BYTES) throw new Error("size");
  return new File([blob], name, { type: mime || blob.type });
}

export function OneDriveDialog({ mode, exts = null, multiple = false, onClose, onPicked, onFolder, onError }: {
  mode: "files" | "folder"; exts?: string[] | null; multiple?: boolean; onClose: () => void;
  onPicked?: (files: File[]) => void | Promise<void>; onFolder?: (folder: { id: string | null; name: string }) => void; onError: (e: string) => void;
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
      await onPicked?.(files);
    } catch { onError("The file could not be fetched from OneDrive. Try again."); onClose(); }
    finally { setBusy(false); }
  };

  return (
    <dialog ref={ref} onClose={onClose} onCancel={onClose} aria-labelledby="onedrive-title" className="m-auto w-[min(36rem,calc(100vw-1rem))] rounded-lg border border-line p-0 shadow-xl backdrop:bg-navy/40">
      <div className="flex max-h-[80vh] flex-col">
        <div className="flex items-center justify-between gap-2 border-b border-line p-3">
          <h2 id="onedrive-title" className="flex items-center gap-2 text-base font-semibold text-navy"><OneDriveIcon size={18} />{mode === "folder" ? "Choose a OneDrive folder" : "Choose from OneDrive"}</h2>
          <button type="button" onClick={onClose} className="rounded p-1 text-navy/60 hover:bg-hover" aria-label="Close"><X className="h-4 w-4" aria-hidden="true" /></button>
        </div>
        {mode === "files" && <form className="flex gap-2 border-b border-line p-3" onSubmit={(e) => { e.preventDefault(); if (query.trim()) void load(null, query); }}>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search your OneDrive" aria-label="Search your OneDrive" maxLength={100} className="min-w-0 flex-1 rounded-md border border-line px-2 py-1.5 text-sm" />
          <button type="submit" className={btn}><Search className="h-3.5 w-3.5" aria-hidden="true" /> Search</button>
        </form>}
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
            const ok = e.folder || (mode === "files" && extensionAllowed(e.name, exts) && e.size <= 25 * 1024 * 1024);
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
          {mode === "folder" ? (
            <>
              <span className="min-w-0 truncate text-xs text-navy/60">Save in {here.name}</span>
              <button type="button" onClick={() => onFolder?.(here)} className="rounded-md bg-navy px-3 py-1.5 text-sm font-medium text-white">Save here</button>
            </>
          ) : (
            <>
              <span className="text-xs text-navy/60">{chosen.length ? `${chosen.length} chosen` : multiple ? "Tap files to choose them" : "Tap a file to choose it"}</span>
              <button type="button" disabled={!chosen.length || busy} onClick={fetchChosen} className="rounded-md bg-navy px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">{busy ? "Fetching..." : "Use"}</button>
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}

