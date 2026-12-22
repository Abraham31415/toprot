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
