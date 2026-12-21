import type { SupabaseClient } from "@supabase/supabase-js";
import { CloudError, PROVIDER_NAME, type Provider } from "./providers";
import { accessToken } from "./tokens";
import { isOneDriveId } from "./files";

// Optional sync between a Writing document and its cloud copy (plan PR 40). Service role only, after the caller has checked access.

export type CloudLink = {
  id: string; manuscript_id: string; study_id: string; user_id: string; provider: Provider; file_id: string; file_name: string;
  web_url: string | null; cloud_version: string; local_revision: number; last_synced_at: string;
};
export type CloudMeta = { name: string; version: string; webUrl: string | null; native: boolean } | "gone";
export type LinkState = "same" | "toprot" | "cloud" | "both" | "gone";

/** Where the two sides stand against the last sync. */
export function linkState(link: Pick<CloudLink, "cloud_version" | "local_revision">, meta: CloudMeta, revision: number): LinkState {
  if (meta === "gone") return "gone";
  const cloud = meta.version !== link.cloud_version;
  const here = revision > Number(link.local_revision);
  return cloud && here ? "both" : cloud ? "cloud" : here ? "toprot" : "same";
}

const GOOGLE_ID = /^[A-Za-z0-9_-]{10,200}$/;
export const validFileId = (p: Provider, id: string) => (p === "google" ? GOOGLE_ID.test(id) : isOneDriveId(id));

/** The cloud file's name, change marker and address. Google's marker is its modified time; OneDrive's is cTag, which only content changes move. */
export async function cloudMeta(db: SupabaseClient, userId: string, p: Provider, fileId: string, f: typeof fetch = fetch): Promise<CloudMeta> {
  if (!validFileId(p, fileId)) return "gone";
  const token = await accessToken(db, userId, p, f);
  const url = p === "google"
    ? `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,modifiedTime,webViewLink,trashed,mimeType&supportsAllDrives=true`
    : `https://graph.microsoft.com/v1.0/me/drive/items/${encodeURIComponent(fileId)}?$select=id,name,cTag,webUrl,deleted`;
  const res = await f(url, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }).catch(() => { throw new CloudError(`Could not reach ${PROVIDER_NAME[p]}. Try again shortly.`); });
  if (res.status === 404 || res.status === 410) return "gone";
  if (res.status === 401) throw new CloudError(`${PROVIDER_NAME[p]} access has ended. Connect again on your Account page.`, true);
  if (!res.ok) throw new CloudError(`${PROVIDER_NAME[p]} returned an error (${res.status}).`);
  const j = (await res.json()) as { name?: string; modifiedTime?: string; webViewLink?: string; trashed?: boolean; mimeType?: string; cTag?: string; webUrl?: string; deleted?: unknown };
  if (j.trashed || j.deleted) return "gone";
  const web = p === "google" ? j.webViewLink : j.webUrl;
  return {
    name: String(j.name ?? "").slice(0, 300),
    version: String((p === "google" ? j.modifiedTime : j.cTag) ?? "").slice(0, 300),
    webUrl: typeof web === "string" && web.startsWith("https://") ? web.slice(0, 2000) : null,
    native: p === "google" && typeof j.mimeType === "string" && j.mimeType.startsWith("application/vnd.google-apps."),
  };
}

/** Records the cloud copy and the document's revision as in step, now. */
export async function recordSync(db: SupabaseClient, link: Pick<CloudLink, "id">, meta: Exclude<CloudMeta, "gone">, revision: number): Promise<void> {
  await db.from("cloud_links").update({ file_name: meta.name, web_url: meta.webUrl, cloud_version: meta.version, local_revision: revision, last_synced_at: new Date().toISOString() }).eq("id", link.id);
}
