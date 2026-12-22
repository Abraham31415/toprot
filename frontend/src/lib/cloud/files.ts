// Reading files from Google Drive and OneDrive (plan PR 37). Pure request builders and response readers, so they can be tested.

export const MAX_CLOUD_FILE_BYTES = 25 * 1024 * 1024;

/** Google's own documents have no file to download; they are exported to the nearest common format. */
export const GOOGLE_EXPORT: Record<string, { mime: string; ext: string }> = {
  "application/vnd.google-apps.document": { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ext: "docx" },
  "application/vnd.google-apps.spreadsheet": { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ext: "xlsx" },
  "application/vnd.google-apps.presentation": { mime: "application/pdf", ext: "pdf" },
  "application/vnd.google-apps.drawing": { mime: "image/png", ext: "png" },
};

export type GoogleDoc = { id: string; name: string; mimeType: string; sizeBytes?: number };

/** Where the browser downloads a picked Google file from, and the name and type the file gets. */
export function googleDownload(d: GoogleDoc): { url: string; name: string; mime: string } {
  const id = encodeURIComponent(d.id);
  const exp = GOOGLE_EXPORT[d.mimeType];
  if (exp) {
    const name = /\.[a-z0-9]{2,5}$/i.test(d.name) ? d.name.replace(/\.[a-z0-9]{2,5}$/i, `.${exp.ext}`) : `${d.name}.${exp.ext}`;
    return { url: `https://www.googleapis.com/drive/v3/files/${id}/export?mimeType=${encodeURIComponent(exp.mime)}`, name, mime: exp.mime };
  }
  return { url: `https://www.googleapis.com/drive/v3/files/${id}?alt=media`, name: d.name, mime: d.mimeType };
}

/** Extensions a picker should offer, from an accept string such as ".ris,.bib" or "application/pdf,.pdf". */
export function acceptedExtensions(accept: string | undefined): string[] | null {
  if (!accept) return null;
  const exts = accept.split(",").map((s) => s.trim().toLowerCase()).filter((s) => s.startsWith(".")).map((s) => s.slice(1));
  return exts.length ? exts : null;
}
export function extensionAllowed(name: string, exts: string[] | null, exported = false): boolean {
  if (!exts || exported) return true;
  const ext = name.toLowerCase().split(".").pop() ?? "";
  return exts.includes(ext);
}

export type DriveEntry = { id: string; name: string; folder: boolean; size: number; mime: string | null; modified: string | null };

type GraphItem = { id?: string; name?: string; size?: number; folder?: unknown; file?: { mimeType?: string }; lastModifiedDateTime?: string; remoteItem?: unknown; package?: unknown };

/** OneDrive's list results as rows to show: folders first, then files, each in name order. Notebooks and shortcuts are left out. */
export function oneDriveEntries(items: GraphItem[]): DriveEntry[] {
  return items
    .filter((i) => typeof i.id === "string" && typeof i.name === "string" && (i.folder || i.file) && !i.package && !i.remoteItem)
    .map((i) => ({ id: i.id!, name: i.name!, folder: !!i.folder, size: Number(i.size) || 0, mime: i.file?.mimeType ?? null, modified: i.lastModifiedDateTime ?? null }))
    .sort((a, b) => (a.folder === b.folder ? a.name.localeCompare(b.name) : a.folder ? -1 : 1));
}

const GRAPH = "https://graph.microsoft.com/v1.0";
const ITEM_ID = /^[A-Za-z0-9!._-]{1,200}$/;
export const isOneDriveId = (id: string) => ITEM_ID.test(id);

export function oneDriveListUrl(folderId: string | null): string {
  const sel = "$select=id,name,size,folder,file,lastModifiedDateTime,package,remoteItem&$top=200";
  return folderId ? `${GRAPH}/me/drive/items/${encodeURIComponent(folderId)}/children?${sel}` : `${GRAPH}/me/drive/root/children?${sel}`;
}
export function oneDriveSearchUrl(q: string): string {
  const safe = q.replace(/'/g, "''").slice(0, 100);
  return `${GRAPH}/me/drive/root/search(q='${encodeURIComponent(safe)}')?$select=id,name,size,folder,file,lastModifiedDateTime,package,remoteItem&$top=100`;
}
export const oneDriveItemUrl = (id: string) => `${GRAPH}/me/drive/items/${encodeURIComponent(id)}`;
