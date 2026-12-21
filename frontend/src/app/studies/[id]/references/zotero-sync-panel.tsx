"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { Hint } from "@/components/ds";
import type { PullResult } from "@/lib/refs/zotero-pull";
import { connectZotero, disconnectZotero, pullZotero, setZoteroAutoPull, type ZoteroStatus } from "./zotero-actions";

const f = "w-full rounded-lg border border-navy/20 bg-white px-2 py-1.5 text-sm text-navy focus:border-cobalt focus:outline-none";
const btn = "inline-flex items-center gap-1.5 rounded-lg border border-navy/20 bg-white px-3 py-1.5 text-sm text-navy hover:border-cobalt disabled:opacity-50";

export function summarizePull(r: PullResult): string {
  const parts = [r.added && `${r.added} added`, r.updated && `${r.updated} updated`, r.linked && `${r.linked} matched to references already here`].filter(Boolean);
  return `${parts.length ? parts.join(", ") : "Nothing new"} from Zotero.${r.conflicts ? ` ${r.conflicts} changed in both places and were left as they are here.` : ""}${r.more ? " More changes are waiting: pull again." : ""}`;
}

/** Connect the project to a Zotero library with a key that can write, and pull new and changed items (plan PR 34). */
export function ZoteroSyncPanel({ studyId, status, collections, readOnly }: { studyId: string; status: ZoteroStatus; collections: { id: string; name: string }[]; readOnly: boolean }) {
  const router = useRouter();
  const [form, setForm] = useState({ kind: "user" as "user" | "group", libraryId: "", apiKey: "", collectionKey: "", targetCollectionId: "", autoPull: true });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const c = status.connection;
  const run = async (fn: () => Promise<{ result?: PullResult; error?: string }>) => {
    setBusy(true); setMsg(null);
    const r = await fn();
    setBusy(false);
    setMsg(r.error ? { ok: false, text: r.error } : { ok: true, text: r.result ? summarizePull(r.result) : "Saved." });
    router.refresh();
  };

  return (
    <details className="rounded-xl border border-navy/15 bg-white p-3" open={!!c}>
      <summary className="cursor-pointer text-sm font-medium text-navy">Zotero sync{c ? `: ${c.kind === "group" ? "group" : "user"} library ${c.libraryId}${c.collectionKey ? `, collection ${c.collectionKey}` : ""}` : ""}</summary>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`mt-2 text-sm ${msg.ok ? "text-navy/70" : "text-red-700"}`}>{msg.text}</p>}
      {!status.configured ? (
        <p className="mt-2 text-sm text-navy/70">Zotero sync is not switched on for ToProt yet. You can still import from Zotero once with Import.</p>
      ) : c ? (
        <div className="mt-2 space-y-2 text-sm text-navy">
          <p className="text-navy/70">{c.lastSyncedAt ? `Last pulled ${new Date(c.lastSyncedAt).toLocaleString("en-GB")}.` : "Not pulled yet."}{c.lastResult && !msg ? ` ${summarizePull(c.lastResult)}` : ""}</p>
          {!readOnly && (
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className={btn} disabled={busy} onClick={() => run(() => pullZotero(studyId))}><RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />{busy ? "Pulling..." : "Pull changes now"}</button>
              <label className="flex items-center gap-2"><input type="checkbox" defaultChecked={c.autoPull} disabled={busy} onChange={async (e) => { const r = await setZoteroAutoPull(studyId, e.target.checked); if (r.error) setMsg({ ok: false, text: r.error }); }} /> Pull every day</label>
              <button type="button" className="text-xs text-navy/60 underline" disabled={busy} onClick={() => { if (window.confirm("Disconnect Zotero? The stored key is deleted. References stay in this project.")) void run(async () => { const r = await disconnectZotero(studyId); return r.error ? r : {}; }); }}>Disconnect</button>
            </div>
          )}
          <Hint>New and changed Zotero items come into this project. A reference you edited here since the last pull is not overwritten. Sending changes back to Zotero comes next.</Hint>
        </div>
      ) : readOnly ? (
        <p className="mt-2 text-sm text-navy/70">An editor of this project can connect a Zotero library.</p>
      ) : (
        <form className="mt-2 grid gap-2 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void run(() => connectZotero(studyId, { ...form })); }}>
          <div><label htmlFor="zs-kind" className="block text-xs text-navy/70">Library</label><select id="zs-kind" className={f} value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as "user" | "group" })}><option value="user">My library</option><option value="group">A group library</option></select></div>
          <div><label htmlFor="zs-id" className="block text-xs text-navy/70">{form.kind === "group" ? "Group ID" : "User ID"}</label><input id="zs-id" className={f} inputMode="numeric" value={form.libraryId} onChange={(e) => setForm({ ...form, libraryId: e.target.value })} /></div>
          <div className="sm:col-span-2"><label htmlFor="zs-key" className="block text-xs text-navy/70">API key with write access</label><input id="zs-key" className={f} autoComplete="off" value={form.apiKey} onChange={(e) => setForm({ ...form, apiKey: e.target.value })} /></div>
          <div><label htmlFor="zs-coll" className="block text-xs text-navy/70">Zotero collection key (optional)</label><input id="zs-coll" className={f} maxLength={8} value={form.collectionKey} onChange={(e) => setForm({ ...form, collectionKey: e.target.value })} /></div>
          <div><label htmlFor="zs-target" className="block text-xs text-navy/70">Put new references in</label><select id="zs-target" className={f} value={form.targetCollectionId} onChange={(e) => setForm({ ...form, targetCollectionId: e.target.value })}><option value="">No collection</option>{collections.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
          <label className="flex items-center gap-2 text-sm text-navy sm:col-span-2"><input type="checkbox" checked={form.autoPull} onChange={(e) => setForm({ ...form, autoPull: e.target.checked })} /> Pull every day</label>
          <div className="sm:col-span-2"><button type="submit" className={btn} disabled={busy || !form.libraryId || !form.apiKey}>{busy ? "Connecting..." : "Connect and pull"}</button></div>
          <Hint label="How to get a key" className="sm:col-span-2">Create a key at zotero.org/settings/keys with &quot;Allow library access&quot; and &quot;Allow write access&quot; (and the group, for a group library). Your user ID is on the same page. ToProt stores the key encrypted and uses it only to sync this project. References that came from an earlier one-off import are matched by DOI.</Hint>
        </form>
      )}
    </details>
  );
}
