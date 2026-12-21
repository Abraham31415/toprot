"use server";

import { revalidatePath } from "next/cache";
import { requireProject } from "@/lib/collab/access";
import { createAdminClient } from "@/lib/supabase/admin";
import { sealSecret, secretsConfigured } from "@/lib/crypto/secrets";
import { isUuid } from "@/lib/refs/validate";
import { ZoteroError } from "@/lib/refs/zotero";
import { checkKey, isCollectionKey } from "@/lib/refs/zotero-sync";
import { pullZoteroConnection, type PullResult, type ZoteroConnection } from "@/lib/refs/zotero-pull";
import { conflictVersions, pushPreview, pushToZotero, resolveConflict, settleDeletions, type PushPreview, type PushResult } from "@/lib/refs/zotero-push";
import { compareFields } from "@/lib/refs/zotero-write";

// Zotero sync, part 1 (plan PR 34). The key is sealed on the server and never sent back to the browser.

export type ZoteroStatus = {
  configured: boolean;
  connection: null | { kind: "user" | "group"; libraryId: string; collectionKey: string | null; targetCollectionId: string | null; autoPull: boolean; lastSyncedAt: string | null; lastResult: PullResult | null; preview: PushPreview | null };
};

const COLUMNS = "study_id, library_kind, library_id, collection_key, target_collection_id, api_key_sealed, auto_pull, last_version, last_synced_at, last_result";
const message = (e: unknown) => (e instanceof ZoteroError ? e.message : "Zotero sync failed. Try again shortly.");
const missingTable = (m: string) => /zotero_connections|zotero_key|schema cache/i.test(m);

export async function zoteroStatus(studyId: string): Promise<ZoteroStatus & { error?: string }> {
  const base: ZoteroStatus = { configured: secretsConfigured(), connection: null };
  if (!isUuid(studyId)) return { ...base, error: "Unknown project." };
  const a = await requireProject(studyId, "read");
  if (!a.ok) return { ...base, error: a.error };
  const { data, error } = await createAdminClient().from("zotero_connections").select(COLUMNS).eq("study_id", studyId).maybeSingle();
  if (error) return missingTable(error.message) ? { ...base, configured: false } : { ...base, error: "Could not read the Zotero connection." };
  const c = data as (ZoteroConnection & { last_result: PullResult | null }) | null;
  const preview = c ? await pushPreview(createAdminClient(), c).catch(() => null) : null;
  return { ...base, connection: c && { kind: c.library_kind, libraryId: c.library_id, collectionKey: c.collection_key, targetCollectionId: c.target_collection_id, autoPull: c.auto_pull, lastSyncedAt: c.last_synced_at, lastResult: c.last_result, preview } };
}

export async function connectZotero(studyId: string, input: { kind?: unknown; libraryId?: unknown; apiKey?: unknown; collectionKey?: unknown; targetCollectionId?: unknown; autoPull?: unknown }): Promise<{ result?: PullResult; error?: string }> {
  if (!isUuid(studyId)) return { error: "Unknown project." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { error: a.error };
  if (!secretsConfigured()) return { error: "Zotero sync is not switched on for ToProt yet." };
  const kind = input.kind === "group" ? "group" : "user";
  const libraryId = typeof input.libraryId === "string" ? input.libraryId.trim() : "";
  const apiKey = typeof input.apiKey === "string" ? input.apiKey.trim() : "";
  const collectionKey = typeof input.collectionKey === "string" && input.collectionKey.trim() ? input.collectionKey.trim().toUpperCase() : null;
  if (collectionKey && !isCollectionKey(collectionKey)) return { error: "The Zotero collection key should be 8 letters and digits (it is in the collection's web address)." };
  const target = typeof input.targetCollectionId === "string" && input.targetCollectionId ? input.targetCollectionId : null;
  if (target) {
    if (!isUuid(target)) return { error: "Unknown collection." };
    const { data: coll } = await a.supabase.from("reference_collections").select("id").eq("id", target).eq("study_id", studyId).maybeSingle();
    if (!coll) return { error: "That collection is not in this project." };
  }
  try { await checkKey({ kind, id: libraryId }, apiKey); } catch (e) { return { error: message(e) }; }
  const db = createAdminClient();
  const row = { study_id: studyId, connected_by: a.userId, library_kind: kind, library_id: libraryId, collection_key: collectionKey, target_collection_id: target, api_key_sealed: sealSecret(apiKey), auto_pull: input.autoPull === true, last_version: 0, last_synced_at: null, last_result: null };
  const { error } = await db.from("zotero_connections").upsert(row, { onConflict: "study_id" });
  if (error) return { error: missingTable(error.message) ? "Zotero sync needs a database update first (20270129090000_zotero_sync.sql)." : "Could not save the connection." };
  return pull(studyId);
}

async function pull(studyId: string): Promise<{ result?: PullResult; error?: string }> {
  const db = createAdminClient();
  const { data } = await db.from("zotero_connections").select(COLUMNS).eq("study_id", studyId).maybeSingle();
  if (!data) return { error: "This project is not connected to Zotero." };
  try {
    const result = await pullZoteroConnection(db, data as ZoteroConnection);
    revalidatePath(`/studies/${studyId}/references`);
    return { result };
  } catch (e) {
    return { error: e instanceof Error && !(e instanceof ZoteroError) ? e.message : message(e) };
  }
}

export async function pullZotero(studyId: string): Promise<{ result?: PullResult; error?: string }> {
  if (!isUuid(studyId)) return { error: "Unknown project." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { error: a.error };
  return pull(studyId);
}

export async function setZoteroAutoPull(studyId: string, on: boolean): Promise<{ error?: string }> {
  if (!isUuid(studyId)) return { error: "Unknown project." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { error: a.error };
  const { error } = await createAdminClient().from("zotero_connections").update({ auto_pull: on === true }).eq("study_id", studyId);
  return error ? { error: "Could not change the setting." } : {};
}

/** Removes the connection and its stored key. References stay, with their link to their Zotero item, so connecting again picks up. */
export async function disconnectZotero(studyId: string): Promise<{ error?: string }> {
  if (!isUuid(studyId)) return { error: "Unknown project." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { error: a.error };
  const { error } = await createAdminClient().from("zotero_connections").delete().eq("study_id", studyId);
  revalidatePath(`/studies/${studyId}/references`);
  return error ? { error: "Could not disconnect." } : {};
}

// --- Sending back (plan PR 35) --------------------------------------------------------------------------------------------------------

async function connectionFor(studyId: string): Promise<{ c?: ZoteroConnection; error?: string }> {
  if (!isUuid(studyId)) return { error: "Unknown project." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { error: a.error };
  const { data } = await createAdminClient().from("zotero_connections").select(COLUMNS).eq("study_id", studyId).maybeSingle();
  return data ? { c: data as ZoteroConnection } : { error: "This project is not connected to Zotero." };
}

/** Pulls first, so nothing newer in Zotero is overwritten, then sends new and edited references. */
export async function sendToZotero(studyId: string): Promise<{ pulled?: PullResult; pushed?: PushResult; error?: string }> {
  const { c, error } = await connectionFor(studyId);
  if (!c) return { error };
  const db = createAdminClient();
  try {
    const pulled = await pullZoteroConnection(db, c);
    const { data: fresh } = await db.from("zotero_connections").select(COLUMNS).eq("study_id", studyId).maybeSingle();
    const pushed = await pushToZotero(db, (fresh ?? c) as ZoteroConnection);
    revalidatePath(`/studies/${studyId}/references`);
    return { pulled, pushed };
  } catch (e) { return { error: message(e) }; }
}

export type Side = { label: string; value: string }[];
export async function compareZoteroVersions(studyId: string, refId: string): Promise<{ mine?: Side; theirs?: Side | null; error?: string }> {
  const { c, error } = await connectionFor(studyId);
  if (!c) return { error };
  if (!isUuid(refId)) return { error: "Unknown reference." };
  try {
    const v = await conflictVersions(createAdminClient(), c, refId);
    if (!v) return { error: "That reference is not linked to Zotero." };
    return { mine: compareFields(v.mine), theirs: v.theirs ? compareFields(v.theirs) : null };
  } catch (e) { return { error: message(e) }; }
}

export async function chooseZoteroVersion(studyId: string, refId: string, choice: "toprot" | "zotero"): Promise<{ outcome?: "done" | "gone" | "changed"; error?: string }> {
  const { c, error } = await connectionFor(studyId);
  if (!c) return { error };
  if (!isUuid(refId) || (choice !== "toprot" && choice !== "zotero")) return { error: "Choose a version." };
  try {
    const outcome = await resolveConflict(createAdminClient(), c, refId, choice);
    revalidatePath(`/studies/${studyId}/references`);
    return { outcome };
  } catch (e) { return { error: message(e) }; }
}

/** The person's answer about references deleted here that are still in Zotero. Nothing is deleted in Zotero without "trash". */
export async function settleZoteroDeletions(studyId: string, keys: string[], action: "trash" | "keep"): Promise<{ count?: number; error?: string }> {
  const { c, error } = await connectionFor(studyId);
  if (!c) return { error };
  if (!Array.isArray(keys) || !keys.length || (action !== "trash" && action !== "keep")) return { error: "Choose what to do." };
  try {
    const count = await settleDeletions(createAdminClient(), c, keys.filter((k) => typeof k === "string"), action);
    revalidatePath(`/studies/${studyId}/references`);
    return { count };
  } catch (e) { return { error: message(e) }; }
}
