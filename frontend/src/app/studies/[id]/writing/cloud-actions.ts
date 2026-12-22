"use server";

import { requireProject } from "@/lib/collab/access";
import { createAdminClient } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/refs/validate";
import { CloudError, isProvider, PROVIDER_NAME, type Provider } from "@/lib/cloud/providers";
import { accessToken } from "@/lib/cloud/tokens";
import { googleDownload } from "@/lib/cloud/files";
import { cloudMeta, linkState, recordSync, validFileId, type CloudLink, type LinkState } from "@/lib/cloud/links";
import { oneDriveFileLink } from "@/lib/cloud/actions";
import { overwriteManuscript } from "./actions";

// Optional sync between a Writing document and its copy in Google Drive or OneDrive (plan PR 40). Each person sees and manages only
// the copies in their own Drive or OneDrive.

type Fail = { error: string };
const fail = (e: unknown, what: string): Fail => ({ error: e instanceof CloudError ? e.message : `${what} Try again.` });

async function gate(studyId: string, manuscriptId: string, capability: "read" | "write" = "read") {
  if (!isUuid(studyId) || !isUuid(manuscriptId)) return { error: "Unknown document." } as Fail;
  const a = await requireProject(studyId, capability);
  if (!a.ok) return { error: a.error } as Fail;
  const { data } = await a.supabase.from("manuscripts").select("id, revision").eq("id", manuscriptId).eq("study_id", studyId).maybeSingle();
  if (!data) return { error: "That document no longer exists." } as Fail;
  return { userId: a.userId, revision: Number(data.revision), db: createAdminClient() };
}

async function linkOf(db: ReturnType<typeof createAdminClient>, userId: string, manuscriptId: string, linkId: string): Promise<CloudLink | null> {
  if (!isUuid(linkId)) return null;
  const { data } = await db.from("cloud_links").select("*").eq("id", linkId).eq("user_id", userId).eq("manuscript_id", manuscriptId).maybeSingle();
  return (data as CloudLink | null) ?? null;
}

/** Keeps a copy just saved to the cloud linked to this document, as in step now. */
export async function linkCloudCopy(studyId: string, manuscriptId: string, provider: string, fileId: string): Promise<{ ok?: true } & Partial<Fail>> {
  const g = await gate(studyId, manuscriptId);
  if ("error" in g) return g;
  if (!isProvider(provider) || !validFileId(provider, fileId)) return { error: "Unknown file." };
  try {
    const meta = await cloudMeta(g.db, g.userId, provider, fileId);
    if (meta === "gone") return { error: "That file is no longer there." };
    const { error } = await g.db.from("cloud_links").upsert({
      manuscript_id: manuscriptId, study_id: studyId, user_id: g.userId, provider, file_id: fileId, file_name: meta.name, web_url: meta.webUrl,
      cloud_version: meta.version, local_revision: g.revision, last_synced_at: new Date().toISOString(),
    }, { onConflict: "manuscript_id,user_id,provider,file_id" });
    if (error) return { error: "The link could not be saved. If this keeps happening, the database update for cloud sync may not be in place yet." };
    return { ok: true };
  } catch (e) { return fail(e, "The link could not be saved."); }
}

export type CloudCopy = { id: string; provider: Provider; name: string; webUrl: string | null; state: LinkState | "unknown"; native: boolean; error?: string };

/** This person's linked copies of the document and where each stands. */
export async function cloudCopies(studyId: string, manuscriptId: string): Promise<{ copies: CloudCopy[] } | Fail> {
  const g = await gate(studyId, manuscriptId);
  if ("error" in g) return g;
  const { data, error } = await g.db.from("cloud_links").select("*").eq("manuscript_id", manuscriptId).eq("user_id", g.userId).order("created_at").limit(10);
  if (error) return { copies: [] };
  const copies: CloudCopy[] = [];
  for (const l of (data ?? []) as CloudLink[]) {
    try {
      const meta = await cloudMeta(g.db, g.userId, l.provider, l.file_id);
      copies.push({ id: l.id, provider: l.provider, name: meta === "gone" ? l.file_name : meta.name, webUrl: meta === "gone" ? null : meta.webUrl, state: linkState(l, meta, g.revision), native: meta !== "gone" && meta.native });
    } catch (e) {
      copies.push({ id: l.id, provider: l.provider, name: l.file_name, webUrl: l.web_url, state: "unknown", native: false, error: e instanceof CloudError ? e.message : `${PROVIDER_NAME[l.provider]} could not be checked.` });
    }
  }
  return { copies };
}

/** Where to send the new Word file when replacing the cloud copy. */
export async function replaceTarget(studyId: string, manuscriptId: string, linkId: string): Promise<{ provider: "google"; token: string; fileId: string } | { provider: "microsoft"; uploadUrl: string } | Fail> {
  const g = await gate(studyId, manuscriptId);
  if ("error" in g) return g;
  const l = await linkOf(g.db, g.userId, manuscriptId, linkId);
  if (!l) return { error: "That copy is no longer linked." };
  try {
    const token = await accessToken(g.db, g.userId, l.provider);
    if (l.provider === "google") return { provider: "google", token, fileId: l.file_id };
    const res = await fetch(`https://graph.microsoft.com/v1.0/me/drive/items/${encodeURIComponent(l.file_id)}/createUploadSession`, {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ item: { "@microsoft.graph.conflictBehavior": "replace" } }), cache: "no-store",
    });
    if (res.status === 404) return { error: "That copy is no longer in OneDrive." };
    if (!res.ok) return { error: `OneDrive did not accept the file (${res.status}).` };
    const j = (await res.json()) as { uploadUrl?: string };
    return j.uploadUrl?.startsWith("https://") ? { provider: "microsoft", uploadUrl: j.uploadUrl } : { error: "OneDrive did not accept the file." };
  } catch (e) { return fail(e, "The cloud copy could not be replaced."); }
}

/** Where to fetch the cloud version from, as a Word file, to bring it in. */
export async function cloudSource(studyId: string, manuscriptId: string, linkId: string): Promise<{ url: string; name: string; mime: string; token?: string } | Fail> {
  const g = await gate(studyId, manuscriptId);
  if ("error" in g) return g;
  const l = await linkOf(g.db, g.userId, manuscriptId, linkId);
  if (!l) return { error: "That copy is no longer linked." };
  try {
    if (l.provider === "microsoft") {
      const link = await oneDriveFileLink(l.file_id);
      return "error" in link ? link : { url: link.url, name: link.name, mime: link.mime };
    }
    const meta = await cloudMeta(g.db, g.userId, "google", l.file_id);
    if (meta === "gone") return { error: "That copy is no longer in Google Drive." };
    const dl = googleDownload({ id: l.file_id, name: meta.name, mimeType: meta.native ? "application/vnd.google-apps.document" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
    return { ...dl, token: await accessToken(g.db, g.userId, "google") };
  } catch (e) { return fail(e, "The cloud version could not be fetched."); }
}

/** After replacing the cloud copy: both sides are in step now. */
export async function markCloudSynced(studyId: string, manuscriptId: string, linkId: string): Promise<{ ok?: true } & Partial<Fail>> {
  const g = await gate(studyId, manuscriptId);
  if ("error" in g) return g;
  const l = await linkOf(g.db, g.userId, manuscriptId, linkId);
  if (!l) return { error: "That copy is no longer linked." };
  try {
    const meta = await cloudMeta(g.db, g.userId, l.provider, l.file_id);
    if (meta === "gone") return { error: "That copy is no longer there." };
    await recordSync(g.db, l, meta, g.revision);
    return { ok: true };
  } catch (e) { return fail(e, "The copy could not be checked."); }
}

/**
 * Brings the cloud version in: this document becomes the cloud version, and what it held before is kept in its history so nothing
 * is lost. The browser has already turned the cloud Word file into a document.
 */
export async function bringInCloudVersion(studyId: string, manuscriptId: string, linkId: string, title: string, content: unknown): Promise<{ ok?: true; revision?: number } & Partial<Fail>> {
  const g = await gate(studyId, manuscriptId, "write");
  if ("error" in g) return g;
  const l = await linkOf(g.db, g.userId, manuscriptId, linkId);
  if (!l) return { error: "That copy is no longer linked." };
  const r = await overwriteManuscript(studyId, manuscriptId, title, content);
  if (!r.ok) return { error: r.error };
  try {
    const meta = await cloudMeta(g.db, g.userId, l.provider, l.file_id);
    if (meta !== "gone") await recordSync(g.db, l, meta, r.revision);
  } catch { /* the document is updated; the next check shows where the copy stands */ }
  return { ok: true, revision: r.revision };
}

export async function unlinkCloudCopy(studyId: string, manuscriptId: string, linkId: string): Promise<{ ok?: true } & Partial<Fail>> {
  const g = await gate(studyId, manuscriptId);
  if ("error" in g) return g;
  if (!isUuid(linkId)) return { error: "Unknown copy." };
  await g.db.from("cloud_links").delete().eq("id", linkId).eq("user_id", g.userId).eq("manuscript_id", manuscriptId);
  return { ok: true };
}

/** Keep both: the cloud copy now belongs to the new document made from it, in step with it. */
export async function moveCloudLink(studyId: string, manuscriptId: string, linkId: string, toManuscriptId: string): Promise<{ ok?: true } & Partial<Fail>> {
  const g = await gate(studyId, manuscriptId);
  if ("error" in g) return g;
  const to = await gate(studyId, toManuscriptId);
  if ("error" in to) return to;
  const l = await linkOf(g.db, g.userId, manuscriptId, linkId);
  if (!l) return { error: "That copy is no longer linked." };
  await g.db.from("cloud_links").update({ manuscript_id: toManuscriptId }).eq("id", l.id);
  try {
    const meta = await cloudMeta(g.db, g.userId, l.provider, l.file_id);
    if (meta !== "gone") await recordSync(g.db, l, meta, to.revision);
  } catch { /* the next check shows where it stands */ }
  return { ok: true };
}
