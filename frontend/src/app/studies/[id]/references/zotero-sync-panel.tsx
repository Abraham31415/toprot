"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { Hint } from "@/components/ds";
import type { PullResult } from "@/lib/refs/zotero-pull";
import { chooseZoteroVersion, compareZoteroVersions, connectZotero, disconnectZotero, pullZotero, sendToZotero, setZoteroAutoPull, settleZoteroDeletions, type Side, type ZoteroStatus } from "./zotero-actions";
import { ServiceIcon } from "@/components/service-icon";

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
      <summary className="cursor-pointer text-sm font-medium text-navy"><ServiceIcon kind="zotero" className="mr-1 inline h-4 w-4 align-[-2px]" />Zotero sync{c ? `: ${c.kind === "group" ? "group" : "user"} library ${c.libraryId}${c.collectionKey ? `, collection ${c.collectionKey}` : ""}` : ""}</summary>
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
          {!readOnly && c.preview && <SendBack studyId={studyId} preview={c.preview} onDone={(t, ok) => { setMsg({ ok, text: t }); router.refresh(); }} />}
          <Hint>New and changed Zotero items come into this project, and you can send new and edited references back. A reference changed in both places is never overwritten: you see both and choose. A reference deleted here is deleted in Zotero only if you say so.</Hint>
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
          <div className="sm:col-span-2"><button type="submit" className={btn} disabled={busy || !form.libraryId || !form.apiKey}><ServiceIcon kind="zotero" />{busy ? "Connecting..." : "Connect and pull"}</button></div>
          <Hint label="How to get a key" className="sm:col-span-2">Create a key at zotero.org/settings/keys with &quot;Allow library access&quot; and &quot;Allow write access&quot; (and the group, for a group library). Your user ID is on the same page. ToProt stores the key encrypted and uses it only to sync this project. References that came from an earlier one-off import are matched by DOI.</Hint>
        </form>
      )}
    </details>
  );
}

function SendBack({ studyId, preview, onDone }: { studyId: string; preview: NonNullable<NonNullable<ZoteroStatus["connection"]>["preview"]>; onDone: (text: string, ok: boolean) => void }) {
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<{ id: string; mine: Side; theirs: Side | null } | null>(null);
  const n = preview.toCreate + preview.toUpdate;
  const send = async () => {
    const parts = [preview.toCreate && `${preview.toCreate} new reference${preview.toCreate === 1 ? "" : "s"}`, preview.toUpdate && `${preview.toUpdate} edited reference${preview.toUpdate === 1 ? "" : "s"}`].filter(Boolean).join(" and ");
    if (!window.confirm(`Send ${parts} to Zotero? Zotero is checked for newer changes first.`)) return;
    setBusy(true);
    const r = await sendToZotero(studyId);
    setBusy(false);
    if (r.error) return onDone(r.error, false);
    const p = r.pushed!;
    onDone(`${[p.created && `${p.created} added to Zotero`, p.updated && `${p.updated} updated in Zotero`].filter(Boolean).join(", ") || "Nothing needed sending"}.${p.conflicts ? ` ${p.conflicts} had changed in Zotero too: choose a version below.` : ""}${p.gone ? ` ${p.gone} no longer exist in Zotero.` : ""}`, true);
  };
  const choose = async (id: string, choice: "toprot" | "zotero") => {
    setBusy(true);
    const r = await chooseZoteroVersion(studyId, id, choice);
    setBusy(false); setOpen(null);
    if (r.error) return onDone(r.error, false);
    onDone(r.outcome === "changed" ? "Zotero changed again meanwhile. Compare once more." : r.outcome === "gone" ? "That item was deleted in Zotero, so the reference is kept here without a Zotero link." : "Both places now have the version you chose.", r.outcome !== "changed");
  };
  const settle = async (action: "trash" | "keep") => {
    if (action === "trash" && !window.confirm(`Move ${preview.deletions.length} item${preview.deletions.length === 1 ? "" : "s"} to Zotero's trash? You can restore ${preview.deletions.length === 1 ? "it" : "them"} from the trash in Zotero.`)) return;
    setBusy(true);
    const r = await settleZoteroDeletions(studyId, preview.deletions.map((d) => d.key), action);
    setBusy(false);
    onDone(r.error ?? (action === "trash" ? `Moved ${r.count} to Zotero's trash.` : "Kept in Zotero."), !r.error);
  };
  return (
    <div className="space-y-2 border-t border-navy/10 pt-2">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={btn} disabled={busy || n === 0} onClick={send}><ServiceIcon kind="zotero" />{busy ? "Working..." : n ? `Send ${n} to Zotero` : "Nothing to send"}</button>
        {n > 0 && <span className="text-xs text-navy/60">{preview.toCreate} new, {preview.toUpdate} edited here</span>}
      </div>
      {preview.conflicts.length > 0 && (
        <div>
          <p className="text-sm font-medium text-navy">Changed in both places ({preview.conflicts.length})</p>
          <ul className="mt-1 space-y-1">
            {preview.conflicts.map((cf) => (
              <li key={cf.id} className="text-sm">
                <div className="flex flex-wrap items-center gap-2"><span className="min-w-0 flex-1 truncate">{cf.title}</span>
                  <button type="button" className="text-xs text-cobalt underline" disabled={busy} onClick={async () => { const r = await compareZoteroVersions(studyId, cf.id); if (r.error) onDone(r.error, false); else setOpen({ id: cf.id, mine: r.mine!, theirs: r.theirs ?? null }); }}>Compare</button>
                </div>
                {open?.id === cf.id && (
                  <div className="mt-1 rounded-lg border border-navy/10 p-2">
                    <div className="grid gap-2 sm:grid-cols-2">
                      {([["In ToProt", open.mine], ["In Zotero", open.theirs]] as [string, Side | null][]).map(([h, side]) => (
                        <dl key={h} className="space-y-0.5 text-xs">
                          <dt className="font-semibold text-navy">{h}</dt>
                          {side ? side.map((f2, i) => { const other = (h === "In ToProt" ? open.theirs : open.mine)?.[i]?.value; return <dd key={f2.label} className={other !== undefined && other !== f2.value ? "rounded bg-amber-50 px-1" : "px-1"}><span className="text-navy/55">{f2.label}: </span>{f2.value || "–"}</dd>; }) : <dd className="text-navy/60">Deleted in Zotero.</dd>}
                        </dl>
                      ))}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button type="button" className={btn} disabled={busy} onClick={() => choose(cf.id, "toprot")}>Keep ToProt&apos;s</button>
                      {open.theirs && <button type="button" className={btn} disabled={busy} onClick={() => choose(cf.id, "zotero")}>Use Zotero&apos;s</button>}
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {preview.deletions.length > 0 && (
        <div>
          <p className="text-sm font-medium text-navy">Deleted here, still in Zotero ({preview.deletions.length})</p>
          <ul className="mt-1 max-h-32 overflow-y-auto text-xs text-navy/70">{preview.deletions.slice(0, 50).map((d) => <li key={d.key} className="truncate">{d.title || d.key}</li>)}</ul>
          <div className="mt-1 flex flex-wrap gap-2">
            <button type="button" className={btn} disabled={busy} onClick={() => settle("keep")}>Keep in Zotero</button>
            <button type="button" className={`${btn} text-red-700`} disabled={busy} onClick={() => settle("trash")}>Move to Zotero&apos;s trash</button>
          </div>
        </div>
      )}
    </div>
  );
}
