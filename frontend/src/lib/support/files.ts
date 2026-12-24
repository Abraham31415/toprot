import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Rpc } from "./outbound";

// Files attached to emails sent from the admin inbox. See supabase/migrations/20270307090000_support_email_files.sql.
//
// A file is added once (console or connector), kept in the private bucket support-files, and becomes "ready" only after the server
// has read it back, checked that its first bytes match its type, and recorded its size and SHA-256. Sending reads it again and
// refuses to send if the SHA-256 has changed, so what goes out is the file that was checked and shown in the preview.

export const SUPPORT_FILES_BUCKET = "support-files";
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_FILES_PER_EMAIL = 5;
export const MAX_EMAIL_FILES_BYTES = 15 * 1024 * 1024;
/** Largest file the connector takes as base64 in the call itself; bigger files go to a signed upload address. */
export const MAX_INLINE_BYTES = 150_000;

const TYPES: Record<string, string> = {
  pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp",
  txt: "text/plain", csv: "text/csv",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};
export const ALLOWED_EXTENSIONS = Object.keys(TYPES);

export class SupportFileError extends Error {}

export type StoredFile = {
  id: string; name: string; type: string; size: number | null; sha256: string | null; path: string;
  source: "console" | "connector"; status: "pending" | "ready" | "deleted"; created_at: string; ready_at: string | null;
};

/** The file name without any folder, control characters or quotes, at most 120 characters. Null when nothing usable is left. */
export function cleanFileName(raw: string): string | null {
  const base = raw.split(/[\\/]/).pop() ?? "";
  const name = base.replace(/[\u0000-\u001f\u007f"<>]/g, "").replace(/\s+/g, " ").trim();
  if (!name || name === "." || name === "..") return null;
  if (name.length <= 120) return name;
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 && name.length - dot <= 6 ? name.slice(dot) : "";
  return name.slice(0, 120 - ext.length) + ext;
}

/** The email type for a file name, from its extension. Null for a kind of file that cannot be attached. */
export function typeForName(name: string): string | null {
  const ext = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";
  return TYPES[ext] ?? null;
}

const starts = (b: Uint8Array, sig: number[], at = 0) => b.length >= at + sig.length && sig.every((x, i) => b[at + i] === x);
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

/** Whether the first bytes are what a file of this type starts with, so a renamed program is not sent as a PDF. */
export function contentMatchesType(type: string, b: Uint8Array): boolean {
  switch (type) {
    case "application/pdf": return starts(b, ascii("%PDF-"));
    case "image/png": return starts(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case "image/jpeg": return starts(b, [0xff, 0xd8, 0xff]);
    case "image/gif": return starts(b, ascii("GIF87a")) || starts(b, ascii("GIF89a"));
    case "image/webp": return starts(b, ascii("RIFF")) && starts(b, ascii("WEBP"), 8);
    case "text/plain": case "text/csv": return !b.subarray(0, 8192).includes(0);
    default: return type.startsWith("application/vnd.openxmlformats-officedocument.") && starts(b, [0x50, 0x4b, 0x03, 0x04]);
  }
}

export const sha256Hex = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

/** Where the bytes are kept. The real one is Supabase Storage; tests use a stand-in. */
export type FileStore = {
  upload(path: string, bytes: Uint8Array, type: string): Promise<void>;
  download(path: string): Promise<Uint8Array | null>;
  /** An address that takes one upload of this path for two hours, and the token for supabase-js uploadToSignedUrl. */
  signedUpload(path: string): Promise<{ url: string; token: string }>;
  remove(path: string): Promise<void>;
};

export function supabaseFileStore(db: SupabaseClient): FileStore {
  const bucket = () => db.storage.from(SUPPORT_FILES_BUCKET);
  return {
    async upload(path, bytes, type) {
      const { error } = await bucket().upload(path, bytes, { contentType: type, upsert: false });
      if (error) throw new SupportFileError("The file could not be stored. Try again.");
    },
    async download(path) {
      const { data, error } = await bucket().download(path);
      if (error || !data) return null;
      return new Uint8Array(await data.arrayBuffer());
    },
    async signedUpload(path) {
      const { data, error } = await bucket().createSignedUploadUrl(path);
      if (error || !data) throw new SupportFileError("An upload address could not be made. Check that the support-files bucket exists (migration 20270307090000).");
      return { url: data.signedUrl, token: data.token };
    },
    async remove(path) {
      await bucket().remove([path]).catch(() => undefined);
    },
  };
}

/**
 * Reads a file that is still pending back from storage, checks it and marks it ready. A ready file is returned as it is. Throws
 * SupportFileError with a sentence for the administrator when the file is missing, too big, of another kind or not what was declared.
 */
export async function checkFile(rpc: Rpc, store: FileStore, f: StoredFile, ip: string | null): Promise<StoredFile> {
  if (f.status === "ready") return f;
  if (f.status !== "pending") throw new SupportFileError(`${f.name} has been removed.`);
  const bytes = await store.download(f.path);
  if (!bytes) throw new SupportFileError(`${f.name} has not been uploaded yet. Upload it to the address you were given, then try again.`);
  if (bytes.byteLength > MAX_FILE_BYTES) throw new SupportFileError(`${f.name} is larger than 10 MB.`);
  const type = typeForName(f.name);
  if (!type) throw new SupportFileError(`${f.name} is not a kind of file that can be attached (${ALLOWED_EXTENSIONS.join(", ")}).`);
  if (!contentMatchesType(type, bytes)) throw new SupportFileError(`${f.name} does not look like a ${type.split("/").pop()} file. Check that it is the right file.`);
  const sha = sha256Hex(bytes);
  if ((f.size !== null && f.size !== bytes.byteLength) || (f.sha256 !== null && f.sha256 !== sha)) {
    throw new SupportFileError(`${f.name} in storage is not the file that was declared (size ${bytes.byteLength} bytes, SHA-256 ${sha}). Add it again.`);
  }
  return (await rpc("admin_support_file_ready", { p_id: f.id, p_size: bytes.byteLength, p_sha256: sha, p_type: type, p_ip: ip })) as StoredFile;
}

/** Looks the given ids up, checks any that are still pending, and returns them in the order given. */
export async function readyFiles(rpc: Rpc, store: FileStore, ids: string[], ip: string | null): Promise<StoredFile[]> {
  if (ids.length === 0) return [];
  if (ids.length > MAX_FILES_PER_EMAIL) throw new SupportFileError(`Attach at most ${MAX_FILES_PER_EMAIL} files to one email.`);
  const rows = ((await rpc("admin_support_files_get", { p_ids: ids })) as StoredFile[] | null) ?? [];
  const out: StoredFile[] = [];
  for (const id of ids) {
    const f = rows.find((r) => r.id === id);
    if (!f) throw new SupportFileError(`There is no file ${id}. Use one from list_attachments or add_attachment.`);
    out.push(await checkFile(rpc, store, f, ip));
  }
  const total = out.reduce((n, f) => n + (f.size ?? 0), 0);
  if (total > MAX_EMAIL_FILES_BYTES) throw new SupportFileError("The files together are larger than 15 MB, the most one email may carry.");
  return out;
}

export type EmailAttachment = { filename: string; content: string; contentType: string };

/** The bytes of the files begin_send returned, as base64 for Resend, each checked against the SHA-256 recorded for it. */
export async function attachmentsForSend(store: FileStore, files: { name: string; type: string; sha256: string; path: string }[]): Promise<EmailAttachment[]> {
  const out: EmailAttachment[] = [];
  for (const f of files) {
    const bytes = await store.download(f.path);
    if (!bytes) throw new SupportFileError(`${f.name} could not be read from storage.`);
    if (sha256Hex(bytes) !== f.sha256) throw new SupportFileError(`${f.name} changed in storage after it was checked, so the email was not sent.`);
    out.push({ filename: f.name, content: Buffer.from(bytes).toString("base64"), contentType: f.type });
  }
  return out;
}

/** Ready files, as the compose and reply forms list them. Empty when the files migration is not applied yet. */
export function attachable(rows: StoredFile[] | null | undefined): { id: string; name: string; size: number }[] {
  return (rows ?? []).filter((f) => f.status === "ready" && f.size !== null).map((f) => ({ id: f.id, name: f.name, size: f.size! }));
}
