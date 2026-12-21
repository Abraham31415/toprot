import type { SupabaseClient } from "@supabase/supabase-js";
import { openSecret } from "@/lib/crypto/secrets";
import { refToRowFields, rowToRef, type RefRow } from "./convert";
import { ZoteroError, zoteroToRef } from "./zotero";
import { createItems, editedSinceSync, getItem, libraryPath, patchItem, trashItems, type Library } from "./zotero-sync";
import { refToZotero } from "./zotero-write";
import type { ZoteroConnection } from "./zotero-pull";

// Zotero sync, part 2 (plan PR 35): sending new and edited references back, choosing between two changed versions, and acting on
// deletions only when asked. All with the service role after the caller has checked edit access.

type Row = RefRow & { id: string; zotero_key: string | null; zotero_library: string | null; zotero_version: number | null; zotero_synced_at: string | null; zotero_conflict_version: number | null; updated_at: string };
export type PushPreview = { toCreate: number; toUpdate: number; conflicts: { id: string; title: string }[]; deletions: { key: string; title: string }[] };
export type PushResult = { created: number; updated: number; conflicts: number; gone: number };

const libOf = (c: ZoteroConnection): Library => ({ kind: c.library_kind, id: c.library_id });
function keyOf(c: ZoteroConnection): string {
  const k = openSecret(c.api_key_sealed);
  if (!k) throw new ZoteroError("The stored Zotero key can no longer be read. Disconnect and connect again.");
  return k;
}
const isEdited = (r: Row) => editedSinceSync({ id: r.id, ref: rowToRef(r), tags: [], zoteroKey: r.zotero_key, zoteroVersion: r.zotero_version, zoteroSyncedAt: r.zotero_synced_at, updatedAt: r.updated_at });

async function rowsOf(db: SupabaseClient, studyId: string): Promise<Row[]> {
  const { data, error } = await db.from("study_references").select("*").eq("study_id", studyId);
  if (error) throw new Error("Could not read the project's references.");
  return (data ?? []) as Row[];
}

/** What sending would do, worked out from the database alone. */
export async function pushPreview(db: SupabaseClient, c: ZoteroConnection): Promise<PushPreview> {
  const path = libraryPath(libOf(c));
  const rows = await rowsOf(db, c.study_id);
  const { data: dels } = await db.from("zotero_pending_deletions").select("zotero_key, title").eq("study_id", c.study_id).eq("zotero_library", path).order("deleted_at").limit(200);
  return {
    toCreate: rows.filter((r) => !r.zotero_key).length,
    toUpdate: rows.filter((r) => r.zotero_key && r.zotero_library === path && r.zotero_conflict_version === null && isEdited(r)).length,
    conflicts: rows.filter((r) => r.zotero_key && r.zotero_library === path && r.zotero_conflict_version !== null).map((r) => ({ id: r.id, title: r.title })),
    deletions: ((dels ?? []) as { zotero_key: string; title: string }[]).map((d) => ({ key: d.zotero_key, title: d.title })),
  };
}

/** Sends references that are not in Zotero yet, and those edited here since they were last in line with Zotero. */
export async function pushToZotero(db: SupabaseClient, c: ZoteroConnection, f: typeof fetch = fetch): Promise<PushResult> {
  const lib = libOf(c), apiKey = keyOf(c), path = libraryPath(lib);
  const rows = await rowsOf(db, c.study_id);
  const out: PushResult = { created: 0, updated: 0, conflicts: 0, gone: 0 };
  const stamp = () => { const now = new Date().toISOString(); return { zotero_synced_at: now, updated_at: now, zotero_conflict_version: null }; };

  const fresh = rows.filter((r) => !r.zotero_key).slice(0, 500);
  if (fresh.length) {
    const made = await createItems(lib, apiKey, fresh.map((r) => ({ ...refToZotero(rowToRef(r)), ...(c.collection_key ? { collections: [c.collection_key] } : {}), tags: (r.tags ?? []).map((tag) => ({ tag })) })), f);
    for (let i = 0; i < fresh.length; i++) {
      const m = made[i];
      if (!m) continue;
      await db.from("study_references").update({ zotero_library: path, zotero_key: m.key, zotero_version: m.version, ...stamp() }).eq("id", fresh[i].id).eq("study_id", c.study_id);
      out.created++;
    }
  }

  for (const r of rows.filter((x) => x.zotero_key && x.zotero_library === path && x.zotero_conflict_version === null && isEdited(x)).slice(0, 200)) {
    const remote = await getItem(lib, apiKey, r.zotero_key!, f);
    if (!remote) { out.gone++; continue; }
    if (remote.version !== Number(r.zotero_version)) {
      await db.from("study_references").update({ zotero_conflict_version: remote.version }).eq("id", r.id).eq("study_id", c.study_id);
      out.conflicts++;
      continue;
    }
    const res = await patchItem(lib, apiKey, r.zotero_key!, remote.version, refToZotero(rowToRef(r), remote.data), f);
    if (res === "gone") { out.gone++; continue; }
    if (res === "conflict") { await db.from("study_references").update({ zotero_conflict_version: remote.version + 1 }).eq("id", r.id).eq("study_id", c.study_id); out.conflicts++; continue; }
    await db.from("study_references").update({ zotero_version: res.version, ...stamp() }).eq("id", r.id).eq("study_id", c.study_id);
    out.updated++;
  }
  return out;
}

/** Both versions of a reference that changed in ToProt and in Zotero, for choosing. */
export async function conflictVersions(db: SupabaseClient, c: ZoteroConnection, refId: string, f: typeof fetch = fetch) {
  const { data } = await db.from("study_references").select("*").eq("id", refId).eq("study_id", c.study_id).maybeSingle();
  const r = data as Row | null;
  if (!r?.zotero_key) return null;
  const remote = await getItem(libOf(c), keyOf(c), r.zotero_key, f);
  const theirs = remote ? zoteroToRef(remote.data)?.ref ?? null : null;
  return { row: r, mine: rowToRef(r), theirs, remote };
}

/** Keeps one version in both places: "toprot" sends this reference to Zotero; "zotero" takes Zotero's into this project. */
export async function resolveConflict(db: SupabaseClient, c: ZoteroConnection, refId: string, choice: "toprot" | "zotero", f: typeof fetch = fetch): Promise<"done" | "gone" | "changed"> {
  const v = await conflictVersions(db, c, refId, f);
  if (!v) return "gone";
  const now = new Date().toISOString();
  const done = { zotero_synced_at: now, updated_at: now, zotero_conflict_version: null };
  if (!v.remote || !v.theirs) {
    // Deleted in Zotero: keep it here, unlinked, so sending creates it again if wanted.
    await db.from("study_references").update({ zotero_key: null, zotero_library: null, zotero_version: null, ...done }).eq("id", refId).eq("study_id", c.study_id);
    return "gone";
  }
  if (choice === "toprot") {
    const res = await patchItem(libOf(c), keyOf(c), v.remote.key, v.remote.version, refToZotero(v.mine, v.remote.data), f);
    if (res === "conflict") return "changed";
    if (res === "gone") return "gone";
    await db.from("study_references").update({ zotero_version: res.version, ...done }).eq("id", refId).eq("study_id", c.study_id);
    return "done";
  }
  const fields = refToRowFields(v.theirs, v.row.source ?? "zotero");
  await db.from("study_references").update({ ...fields, source: v.row.source ?? "zotero", zotero_version: v.remote.version, ...done }).eq("id", refId).eq("study_id", c.study_id);
  return "done";
}

/** Acts on deletions made here: "trash" moves the Zotero items to Zotero's trash, "keep" leaves them in Zotero. Either way they stop asking. */
export async function settleDeletions(db: SupabaseClient, c: ZoteroConnection, keys: string[], action: "trash" | "keep", f: typeof fetch = fetch): Promise<number> {
  const path = libraryPath(libOf(c));
  const { data } = await db.from("zotero_pending_deletions").select("zotero_key").eq("study_id", c.study_id).eq("zotero_library", path).in("zotero_key", keys.slice(0, 200));
  const known = ((data ?? []) as { zotero_key: string }[]).map((d) => d.zotero_key);
  if (!known.length) return 0;
  const moved = action === "trash" ? await trashItems(libOf(c), keyOf(c), known, f) : 0;
  await db.from("zotero_pending_deletions").delete().eq("study_id", c.study_id).eq("zotero_library", path).in("zotero_key", known);
  return action === "trash" ? moved : known.length;
}
