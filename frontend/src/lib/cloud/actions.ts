"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { CloudError, PROVIDER_NAME, providerConfigured } from "./providers";
import { accessToken } from "./tokens";
import { isOneDriveId, MAX_CLOUD_FILE_BYTES, oneDriveEntries, oneDriveItemUrl, oneDriveListUrl, oneDriveSearchUrl, oneDriveSessionUrl, type DriveEntry } from "./files";

// Browsing and fetching files from Google Drive and OneDrive for the signed-in person (plan PR 37). Files go straight from the
// provider to the person's browser, which hands them to the place they chose (project documents, References, Library, Data Studio).

type Fail = { error: string; reconnect?: boolean };
const fail = (e: unknown, what: string): Fail => (e instanceof CloudError ? { error: e.message, reconnect: e.reconnect } : { error: `${what} Try again.` });

async function me(): Promise<string | null> {
  const { data: { user } } = await (await createClient()).auth.getUser();
  return user?.id ?? null;
}

/**
 * What the Google Picker needs: the person's own short-lived Drive token (limited to files they pick or ToProt saved), the API key
 * and the app's project number. The token is theirs and lasts at most an hour.
 */
export async function googlePickerAccess(): Promise<{ token: string; apiKey: string; appId: string } | Fail> {
  const user = await me();
  if (!user) return { error: "Sign in again to continue." };
  const apiKey = process.env.GOOGLE_PICKER_API_KEY, appId = process.env.GOOGLE_CLOUD_PROJECT_NUMBER;
  if (!providerConfigured("google") || !apiKey || !appId) return { error: "Google Drive is not switched on for ToProt yet." };
  try {
    return { token: await accessToken(createAdminClient(), user, "google"), apiKey, appId };
  } catch (e) { return fail(e, "Google Drive could not be opened."); }
}

async function graph<T>(user: string, url: string): Promise<T> {
  const token = await accessToken(createAdminClient(), user, "microsoft");
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }).catch(() => { throw new CloudError("Could not reach OneDrive. Try again shortly."); });
  if (res.status === 401) throw new CloudError("OneDrive access has ended. Connect again on your Account page.", true);
  if (res.status === 404) throw new CloudError("That item is no longer in OneDrive.");
  if (!res.ok) throw new CloudError(`OneDrive returned an error (${res.status}).`);
  return (await res.json()) as T;
}

/** A OneDrive folder's contents (the top of the drive when no folder), or search results across the drive. */
export async function oneDriveBrowse(folderId: string | null, query?: string): Promise<{ entries: DriveEntry[] } | Fail> {
  const user = await me();
  if (!user) return { error: "Sign in again to continue." };
  if (!providerConfigured("microsoft")) return { error: `${PROVIDER_NAME.microsoft} is not switched on for ToProt yet.` };
  if (folderId && !isOneDriveId(folderId)) return { error: "Unknown folder." };
  try {
    const q = query?.trim();
    const j = await graph<{ value?: unknown[] }>(user, q ? oneDriveSearchUrl(q) : oneDriveListUrl(folderId));
    return { entries: oneDriveEntries((j.value ?? []) as Parameters<typeof oneDriveEntries>[0]) };
  } catch (e) { return fail(e, "OneDrive could not be read."); }
}

/** A short-lived link the browser downloads one OneDrive file from. */
export async function oneDriveFileLink(itemId: string): Promise<{ url: string; name: string; size: number; mime: string } | Fail> {
  const user = await me();
  if (!user) return { error: "Sign in again to continue." };
  if (!isOneDriveId(itemId)) return { error: "Unknown file." };
  try {
    const j = await graph<{ name?: string; size?: number; file?: { mimeType?: string }; "@microsoft.graph.downloadUrl"?: string }>(user, oneDriveItemUrl(itemId));
    const url = j["@microsoft.graph.downloadUrl"];
    if (!j.file || !url || !/^https:\/\//.test(url)) return { error: "That item cannot be downloaded." };
    if ((Number(j.size) || 0) > MAX_CLOUD_FILE_BYTES) return { error: "That file is larger than 25 MB." };
    return { url, name: j.name ?? "file", size: Number(j.size) || 0, mime: j.file.mimeType ?? "application/octet-stream" };
  } catch (e) { return fail(e, "The file could not be opened."); }
}

/** Which providers this person has connected and working, for showing the right buttons. */
export async function cloudAvailable(): Promise<{ google: boolean; microsoft: boolean }> {
  const user = await me();
  if (!user) return { google: false, microsoft: false };
  const { data } = await createAdminClient().from("cloud_connections").select("provider, status").eq("user_id", user);
  const ok = new Set(((data ?? []) as { provider: string; status: string }[]).filter((r) => r.status === "ok").map((r) => r.provider));
  return {
    google: ok.has("google") && providerConfigured("google") && !!process.env.GOOGLE_PICKER_API_KEY && !!process.env.GOOGLE_CLOUD_PROJECT_NUMBER,
    microsoft: ok.has("microsoft") && providerConfigured("microsoft"),
  };
}

/**
 * Starts saving a file to OneDrive (plan PR 39): an upload session in the chosen folder (the top of the drive when none). The browser
 * then sends the bytes to the session's own short-lived address. A file with the same name is kept and the new one renamed.
 */
export async function oneDriveUploadSession(folderId: string | null, name: string): Promise<{ uploadUrl: string } | Fail> {
  const user = await me();
  if (!user) return { error: "Sign in again to continue." };
  if (!providerConfigured("microsoft")) return { error: `${PROVIDER_NAME.microsoft} is not switched on for ToProt yet.` };
  if (folderId && !isOneDriveId(folderId)) return { error: "Unknown folder." };
  try {
    const token = await accessToken(createAdminClient(), user, "microsoft");
    const res = await fetch(oneDriveSessionUrl(folderId, name), {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ item: { "@microsoft.graph.conflictBehavior": "rename" } }), cache: "no-store",
    }).catch(() => { throw new CloudError("Could not reach OneDrive. Try again shortly."); });
    if (res.status === 401) throw new CloudError("OneDrive access has ended. Connect again on your Account page.", true);
    if (!res.ok) throw new CloudError(`OneDrive did not accept the file (${res.status}).`);
    const j = (await res.json()) as { uploadUrl?: string };
    if (!j.uploadUrl || !/^https:\/\//.test(j.uploadUrl)) throw new CloudError("OneDrive did not accept the file.");
    return { uploadUrl: j.uploadUrl };
  } catch (e) { return fail(e, "The file could not be saved to OneDrive."); }
}
