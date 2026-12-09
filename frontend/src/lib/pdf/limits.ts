// PDF library limits by plan, as returned by the database (public.pdf_library_usage / pdf_library_limits). The database enforces them;
// these helpers only describe them and spare an upload that would be refused anyway.

export type LibraryLimits = {
  plan: string;
  scope: "user" | "team";
  maxDocuments: number;
  maxStorageBytes: number;
  maxFileBytes: number;
  documents: number;
  bytes: number;
};

/** The ceiling the bucket and table accept, whatever the plan. */
export const HARD_MAX_FILE_BYTES = 50 * 1024 * 1024;
/** Used when the limits could not be read: the Free plan's. */
export const FREE_LIMITS: LibraryLimits = { plan: "free", scope: "user", maxDocuments: 100, maxStorageBytes: 250 * 1024 * 1024, maxFileBytes: 20 * 1024 * 1024, documents: 0, bytes: 0 };

const num = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : fallback);

export function parseLimits(raw: unknown): LibraryLimits {
  if (!raw || typeof raw !== "object") return FREE_LIMITS;
  const r = raw as Record<string, unknown>;
  return {
    plan: typeof r.plan === "string" ? r.plan : "free",
    scope: r.scope === "team" ? "team" : "user",
    maxDocuments: num(r.max_documents, FREE_LIMITS.maxDocuments),
    maxStorageBytes: num(r.max_storage_bytes, FREE_LIMITS.maxStorageBytes),
    maxFileBytes: Math.min(num(r.max_file_bytes, FREE_LIMITS.maxFileBytes), HARD_MAX_FILE_BYTES),
    documents: num(r.documents, 0),
    bytes: num(r.bytes, 0),
  };
}

/** "850 KB", "12.3 MB", "250 MB", "2 GB", "1.5 GB". */
export function formatBytes(n: number): string {
  const KB = 1024, MB = KB * 1024, GB = MB * 1024;
  if (n >= GB) { const v = n / GB; return `${Number.isInteger(v) ? v : v.toFixed(v < 10 ? 1 : 0)} GB`; }
  if (n >= MB) { const v = n / MB; return `${Number.isInteger(v) ? v : v.toFixed(v < 10 ? 1 : 0)} MB`; }
  return `${Math.max(1, Math.round(n / KB))} KB`;
}

const count = (n: number) => n.toLocaleString("en-US");

/** One line for the upload box, e.g. "Library limit: 1,000 PDFs and 2 GB." or "Team library: 5,000 PDFs and 20 GB, shared by the team's members." */
export function limitsLine(l: LibraryLimits): string {
  return l.scope === "team"
    ? `Team library: ${count(l.maxDocuments)} PDFs and ${formatBytes(l.maxStorageBytes)}, shared by the team's members.`
    : `Library limit: ${count(l.maxDocuments)} PDFs and ${formatBytes(l.maxStorageBytes)}.`;
}

/** Why a file of `size` bytes cannot be added now, or null if it fits. */
export function uploadVerdict(l: LibraryLimits, size: number): string | null {
  const shared = l.scope === "team" ? " team" : "";
  if (size > l.maxFileBytes) return `Over the ${formatBytes(l.maxFileBytes)} limit per PDF on your plan (${formatBytes(size)}).`;
  if (l.documents >= l.maxDocuments) return `Your${shared} library holds its maximum of ${count(l.maxDocuments)} PDFs. Delete some to add more.`;
  if (l.bytes + size > l.maxStorageBytes) return `This would go over your${shared} library's ${formatBytes(l.maxStorageBytes)} of storage. Delete some PDFs to add more.`;
  return null;
}

/** The message for a database refusal (pdf_file_too_large, pdf_library_full, pdf_quota_exceeded), or null for any other error. */
export function refusalMessage(l: LibraryLimits, dbMessage: string, size: number): string | null {
  if (dbMessage.includes("pdf_file_too_large")) return uploadVerdict({ ...l, documents: 0, bytes: 0 }, size) ?? `That PDF is over your plan's limit per file.`;
  if (dbMessage.includes("pdf_library_full")) return uploadVerdict({ ...l, documents: l.maxDocuments }, 0);
  if (dbMessage.includes("pdf_quota_exceeded")) return uploadVerdict({ ...l, documents: 0, bytes: l.maxStorageBytes }, Math.max(size, 1));
  return null;
}
