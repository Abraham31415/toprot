import type { SupabaseClient } from "@supabase/supabase-js";
import { openSecret } from "@/lib/crypto/secrets";
import { refToRowFields, rowToRef, type RefRow } from "./convert";
import { ZoteroError } from "./zotero";
import { fetchChanges, libraryPath, planPull, type Library, type LocalRow } from "./zotero-sync";

export type ZoteroConnection = {
  study_id: string; library_kind: "user" | "group"; library_id: string; collection_key: string | null; target_collection_id: string | null;
  api_key_sealed: string; auto_pull: boolean; last_version: number; last_synced_at: string | null;
};
export type PullResult = { added: number; updated: number; linked: number; conflicts: number; unchanged: number; more: boolean };

const clip = (r: ReturnType<typeof refToRowFields>) => ({ ...r, abstract: r.abstract?.slice(0, 20000) ?? null, notes: r.notes?.slice(0, 5000) ?? null, keywords: (r.keywords ?? []).slice(0, 50) });

/**
 * Pulls new and changed items for one connected project with the service role. The caller has already checked that the person may
 * edit the project (or, for the daily run, that the person who connected it still may). Records the outcome on the connection.
 */
export async function pullZoteroConnection(db: SupabaseClient, c: ZoteroConnection, f: typeof fetch = fetch): Promise<PullResult> {
  const apiKey = openSecret(c.api_key_sealed);
  if (!apiKey) throw new ZoteroError("The stored Zotero key can no longer be read. Disconnect and connect again.");
  const lib: Library = { kind: c.library_kind, id: c.library_id };
  const changes = await fetchChanges(lib, apiKey, Number(c.last_version) || 0, { collectionKey: c.collection_key, f });
  const { data, error } = await db.from("study_references").select("*").eq("study_id", c.study_id);
  if (error) throw new Error("Could not read the project's references.");
  const rows = (data ?? []) as (RefRow & { id: string; tags: string[] | null; display_order: number; zotero_key: string | null; zotero_version: number | null; zotero_synced_at: string | null; updated_at: string; zotero_library: string | null })[];
  const path = libraryPath(lib);
  const local: LocalRow[] = rows.filter((r) => !r.zotero_key || r.zotero_library === path).map((r) => ({
    id: r.id, ref: rowToRef(r), tags: r.tags ?? [], zoteroKey: r.zotero_key, zoteroVersion: r.zotero_version === null ? null : Number(r.zotero_version), zoteroSyncedAt: r.zotero_synced_at, updatedAt: r.updated_at,
  }));
  const plan = planPull(local, changes.items);
  const now = new Date().toISOString();
  let order = rows.reduce((m, r) => Math.max(m, r.display_order ?? 0), -1) + 1;
  const link = (key: string, version: number) => ({ zotero_library: path, zotero_key: key, zotero_version: version, zotero_synced_at: now, zotero_conflict_version: null, updated_at: now });

  const inserts = plan.inserts.map((i) => ({ study_id: c.study_id, ...clip(refToRowFields(i.ref, "zotero")), tags: i.tags, collection_id: c.target_collection_id, display_order: order++, ...link(i.key, i.version) }));
  for (let i = 0; i < inserts.length; i += 100) {
    const { error: e } = await db.from("study_references").insert(inserts.slice(i, i + 100));
    if (e) throw new Error("Could not save the new references from Zotero.");
  }
  for (const u of [...plan.updates.map((x) => ({ ...x, source: "zotero" })), ...plan.links.map((x) => ({ ...x, source: undefined }))]) {
    const fields = clip(refToRowFields(u.ref, "zotero"));
    const { error: e } = await db.from("study_references").update({ ...fields, ...(u.source ? {} : { source: undefined }), tags: u.tags, ...link(u.key, u.version) }).eq("id", u.id).eq("study_id", c.study_id);
    if (e) throw new Error("Could not update references from Zotero.");
  }
  // Edited on both sides: the reference is left as it is, and the Zotero version is noted for you to choose (part 2).
  for (const cf of plan.conflicts) await db.from("study_references").update({ zotero_conflict_version: cf.version }).eq("id", cf.id).eq("study_id", c.study_id);
  const result: PullResult = { added: plan.inserts.length, updated: plan.updates.length, linked: plan.links.length, conflicts: plan.conflicts.length, unchanged: plan.unchanged, more: changes.more };
  await db.from("zotero_connections").update({ last_version: changes.nextSince, last_synced_at: now, last_result: result }).eq("study_id", c.study_id);
  return result;
}
