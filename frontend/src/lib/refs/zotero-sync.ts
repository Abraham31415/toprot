import { mergeInto } from "./dedupe";
import { normalizeDoi, type Ref } from "./model";
import { ZoteroError, isZoteroId, isZoteroKey, zoteroToRef, type ZoteroData } from "./zotero";

// Two-way Zotero sync, part 1 (plan PR 34): talking to the Zotero Web API with a stored key, and deciding what a pull does.
// The decisions (planPull) are pure so they can be tested without Zotero or a database.

const API = "https://api.zotero.org";
const COLLECTION = /^[A-Z0-9]{8}$/;
const ITEM_KEY = /^[A-Z0-9]{8}$/;
export type Library = { kind: "user" | "group"; id: string };
export const libraryPath = (l: Library) => `${l.kind === "group" ? "groups" : "users"}/${l.id}`;

type Fetch = typeof fetch;
const headers = (apiKey: string) => ({ "Zotero-API-Key": apiKey, "Zotero-API-Version": "3" });

async function call(f: Fetch, url: string, apiKey: string): Promise<Response> {
  const res = await f(url, { headers: headers(apiKey) }).catch(() => { throw new ZoteroError("Could not reach Zotero. Try again shortly."); });
  if (res.status === 403) throw new ZoteroError("Zotero refused the key. It may have been deleted or lost access to this library.", 403);
  if (res.status === 404) throw new ZoteroError("Zotero could not find that library or collection.", 404);
  if (res.status === 429) throw new ZoteroError("Zotero is limiting requests. Try again in a few minutes.", 429);
  if (!res.ok) throw new ZoteroError(`Zotero returned an error (${res.status}).`, res.status);
  return res;
}

/** Checks the key can read and write the library, so syncing back (part 2) will work. */
export async function checkKey(lib: Library, apiKey: string, f: Fetch = fetch): Promise<void> {
  if (!isZoteroId(lib.id)) throw new ZoteroError("The Zotero user or group ID must be a number (find it at zotero.org/settings/keys).");
  if (!isZoteroKey(apiKey)) throw new ZoteroError("That does not look like a Zotero API key.");
  const res = await call(f, `${API}/keys/current`, apiKey);
  const info = (await res.json()) as { userID?: number; access?: { user?: { library?: boolean; write?: boolean }; groups?: Record<string, { library?: boolean; write?: boolean }> } };
  const access = lib.kind === "user"
    ? (String(info.userID) === lib.id ? info.access?.user : undefined)
    : info.access?.groups?.[lib.id] ?? info.access?.groups?.all;
  if (!access?.library) throw new ZoteroError(lib.kind === "user" ? "This key is for another Zotero account, or cannot read your library." : "This key cannot read that group's library.");
  if (!access.write) throw new ZoteroError("This key can only read. Create a key with write access so changes can go back to Zotero.");
}

export const isCollectionKey = (k: string) => COLLECTION.test(k);

export type RemoteItem = { key: string; version: number; data: ZoteroData };

/**
 * Items changed since `since`, oldest change first, at most `max` of them. `nextSince` is the version to ask from next time: the
 * library's version when everything was read, or just before the first item left for later.
 */
export async function fetchChanges(lib: Library, apiKey: string, since: number, opts: { collectionKey?: string | null; max?: number; f?: Fetch } = {}): Promise<{ items: RemoteItem[]; nextSince: number; more: boolean }> {
  const f = opts.f ?? fetch, max = opts.max ?? 500;
  const scope = `${API}/${libraryPath(lib)}${opts.collectionKey ? `/collections/${opts.collectionKey}` : ""}/items`;
  const vres = await call(f, `${scope}?since=${since}&format=versions&itemType=${encodeURIComponent("-attachment || note || annotation")}`, apiKey);
  const libraryVersion = Number(vres.headers.get("Last-Modified-Version") ?? since) || since;
  const versions = Object.entries((await vres.json()) as Record<string, number>).filter(([k, v]) => ITEM_KEY.test(k) && Number.isFinite(v)).sort((a, b) => a[1] - b[1]);
  const take = versions.slice(0, max);
  const more = versions.length > take.length;
  const items: RemoteItem[] = [];
  for (let i = 0; i < take.length; i += 50) {
    const keys = take.slice(i, i + 50).map(([k]) => k).join(",");
    const res = await call(f, `${API}/${libraryPath(lib)}/items?itemKey=${keys}&format=json`, apiKey);
    for (const it of (await res.json()) as { key?: string; version?: number; data?: ZoteroData }[]) {
      if (it.key && ITEM_KEY.test(it.key) && typeof it.version === "number" && it.data) items.push({ key: it.key, version: it.version, data: it.data });
    }
  }
  return { items, nextSince: more ? versions[take.length][1] - 1 : libraryVersion, more };
}

export type LocalRow = { id: string; ref: Ref; tags: string[]; zoteroKey: string | null; zoteroVersion: number | null; zoteroSyncedAt: string | null; updatedAt: string };
export type PullPlan = {
  inserts: { key: string; version: number; ref: Ref; tags: string[] }[];
  updates: { id: string; key: string; version: number; ref: Ref; tags: string[] }[];
  /** Existing ToProt references (no Zotero link yet) matched by DOI: linked, with blanks filled from Zotero. */
  links: { id: string; key: string; version: number; ref: Ref; tags: string[] }[];
  /** Changed in Zotero and edited in ToProt since the last sync: left alone until you choose (part 2). */
  conflicts: { id: string; key: string; version: number }[];
  unchanged: number;
};

/** A local edit is one saved more than a few seconds after the reference was last brought in line with Zotero. */
export const editedSinceSync = (r: LocalRow) => !!r.zoteroSyncedAt && new Date(r.updatedAt).getTime() - new Date(r.zoteroSyncedAt).getTime() > 5000;

export function planPull(local: LocalRow[], remote: RemoteItem[]): PullPlan {
  const plan: PullPlan = { inserts: [], updates: [], links: [], conflicts: [], unchanged: 0 };
  const byKey = new Map(local.filter((r) => r.zoteroKey).map((r) => [r.zoteroKey!, r]));
  const byDoi = new Map(local.filter((r) => !r.zoteroKey && r.ref.doi).map((r) => [normalizeDoi(r.ref.doi)!, r]));
  const linkedNow = new Set<string>();
  for (const it of remote) {
    const parsed = zoteroToRef(it.data);
    if (!parsed) continue;
    const mine = byKey.get(it.key);
    if (mine) {
      if (mine.zoteroVersion !== null && mine.zoteroVersion >= it.version) { plan.unchanged++; continue; }
      if (editedSinceSync(mine)) { plan.conflicts.push({ id: mine.id, key: it.key, version: it.version }); continue; }
      plan.updates.push({ id: mine.id, key: it.key, version: it.version, ref: parsed.ref, tags: [...new Set([...mine.tags, ...parsed.tags])].slice(0, 30) });
      continue;
    }
    const doi = normalizeDoi(parsed.ref.doi);
    const match = doi ? byDoi.get(doi) : undefined;
    if (match && !linkedNow.has(match.id)) {
      linkedNow.add(match.id);
      plan.links.push({ id: match.id, key: it.key, version: it.version, ref: mergeInto(match.ref, [parsed.ref]), tags: [...new Set([...match.tags, ...parsed.tags])].slice(0, 30) });
      continue;
    }
    plan.inserts.push({ key: it.key, version: it.version, ref: parsed.ref, tags: parsed.tags });
  }
  return plan;
}

// --- Sending back (plan PR 35) --------------------------------------------------------------------------------------------------------

async function write(f: Fetch, url: string, apiKey: string, init: RequestInit & { headers?: Record<string, string> }): Promise<Response> {
  const res = await f(url, { ...init, headers: { ...headers(apiKey), "Content-Type": "application/json", ...(init.headers ?? {}) } }).catch(() => { throw new ZoteroError("Could not reach Zotero. Try again shortly."); });
  if (res.status === 403) throw new ZoteroError("Zotero refused the change. The key may no longer have write access.", 403);
  if (res.status === 429) throw new ZoteroError("Zotero is limiting requests. Try again in a few minutes.", 429);
  return res;
}

/** Creates items (up to 50 per request) and returns each one's new key and version, in the same order; null where Zotero refused it. */
export async function createItems(lib: Library, apiKey: string, items: Record<string, unknown>[], f: Fetch = fetch): Promise<({ key: string; version: number } | null)[]> {
  const out: ({ key: string; version: number } | null)[] = [];
  for (let i = 0; i < items.length; i += 50) {
    const batch = items.slice(i, i + 50);
    const res = await write(f, `${API}/${libraryPath(lib)}/items`, apiKey, { method: "POST", body: JSON.stringify(batch) });
    if (!res.ok) throw new ZoteroError(`Zotero did not accept the new items (${res.status}).`, res.status);
    const body = (await res.json()) as { successful?: Record<string, { key?: string; version?: number }> };
    for (let j = 0; j < batch.length; j++) {
      const ok = body.successful?.[String(j)];
      out.push(ok?.key && ITEM_KEY.test(ok.key) ? { key: ok.key, version: Number(ok.version) || 0 } : null);
    }
  }
  return out;
}

export async function getItem(lib: Library, apiKey: string, itemKey: string, f: Fetch = fetch): Promise<RemoteItem | null> {
  if (!ITEM_KEY.test(itemKey)) return null;
  const res = await f(`${API}/${libraryPath(lib)}/items/${itemKey}?format=json`, { headers: headers(apiKey) }).catch(() => { throw new ZoteroError("Could not reach Zotero. Try again shortly."); });
  if (res.status === 404 || res.status === 410) return null;
  if (!res.ok) throw new ZoteroError(`Zotero returned an error (${res.status}).`, res.status);
  const it = (await res.json()) as { key?: string; version?: number; data?: ZoteroData };
  return it.key && typeof it.version === "number" && it.data ? { key: it.key, version: it.version, data: it.data } : null;
}

/** Changes an item only if it is still at `version`. "conflict" when it changed in Zotero meanwhile, "gone" when it was deleted there. */
export async function patchItem(lib: Library, apiKey: string, itemKey: string, version: number, fields: Record<string, unknown>, f: Fetch = fetch): Promise<{ version: number } | "conflict" | "gone"> {
  const res = await write(f, `${API}/${libraryPath(lib)}/items/${itemKey}`, apiKey, { method: "PATCH", body: JSON.stringify(fields), headers: { "If-Unmodified-Since-Version": String(version) } });
  if (res.status === 412) return "conflict";
  if (res.status === 404 || res.status === 410) return "gone";
  if (!res.ok) throw new ZoteroError(`Zotero did not accept the change (${res.status}).`, res.status);
  return { version: Number(res.headers.get("Last-Modified-Version")) || version + 1 };
}

/** Moves items to Zotero's trash, where they can be restored. Used only after the person asks for it. Returns how many were moved. */
export async function trashItems(lib: Library, apiKey: string, itemKeys: string[], f: Fetch = fetch): Promise<number> {
  const keys = itemKeys.filter((k) => ITEM_KEY.test(k));
  let moved = 0;
  for (let i = 0; i < keys.length; i += 50) {
    const res = await call(f, `${API}/${libraryPath(lib)}/items?format=versions&includeTrashed=1&itemKey=${keys.slice(i, i + 50).join(",")}`, apiKey);
    const versions = (await res.json()) as Record<string, number>;
    for (const [k, v] of Object.entries(versions)) {
      if (!ITEM_KEY.test(k)) continue;
      const r = await patchItem(lib, apiKey, k, v, { deleted: 1 }, f);
      if (typeof r === "object") moved++;
    }
  }
  return moved;
}
