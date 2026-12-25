/**
 * Large imports are sent to a server action in parts: Next refuses an action body over 1 MB, and the actions take at most
 * 100 to 500 items a call. Each part holds at most `maxCount` items and, where items allow, at most about `maxBytes` of JSON.
 */
export function chunkForUpload<T>(items: T[], maxCount = 100, maxBytes = 700_000): T[][] {
  const out: T[][] = [];
  let cur: T[] = [], size = 0;
  for (const it of items) {
    const n = byteLength(JSON.stringify(it) ?? "");
    if (cur.length && (cur.length >= maxCount || size + n > maxBytes)) { out.push(cur); cur = []; size = 0; }
    cur.push(it); size += n + 1;
  }
  if (cur.length) out.push(cur);
  return out;
}

const byteLength = (s: string) => (typeof TextEncoder !== "undefined" ? new TextEncoder().encode(s).length : s.length * 3);

export type BatchTotals = { totals: Record<string, number>; error?: string; sent: number };

/**
 * Sends the items part by part, one call at a time, and adds up every numeric count the calls return (saved, skipped and so on).
 * Stops at the first part that returns an error or throws; `sent` says how many items went in the parts that succeeded.
 */
export async function sendInBatches<T, R extends object>(items: T[], send: (part: T[]) => Promise<R>, opts: { maxCount?: number; maxBytes?: number } = {}): Promise<BatchTotals> {
  const totals: Record<string, number> = {};
  let sent = 0;
  for (const part of chunkForUpload(items, opts.maxCount, opts.maxBytes)) {
    let r: R;
    try { r = await send(part); } catch { return { totals, sent, error: "The connection to ToProt was lost. Check your connection and try again." }; }
    for (const [k, v] of Object.entries(r as Record<string, unknown>)) {
      if (typeof v === "number") totals[k] = (totals[k] ?? 0) + v;
      else if (Array.isArray(v) && (k === "skipped" || k === "failed")) totals[k] = (totals[k] ?? 0) + v.length;
    }
    const error = (r as { error?: unknown }).error;
    if (typeof error === "string" && error) return { totals, sent, error };
    sent += part.length;
  }
  return { totals, sent };
}
