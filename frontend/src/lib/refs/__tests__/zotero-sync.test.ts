import { describe, expect, it, vi } from "vitest";
import { checkKey, fetchChanges, planPull, type LocalRow, type RemoteItem } from "../zotero-sync";
import type { Ref } from "../model";

const KEY = "A".repeat(24);
const json = (body: unknown, headers: Record<string, string> = {}, status = 200) => new Response(JSON.stringify(body), { status, headers });

describe("Zotero key check", () => {
  it("needs read and write access to the library", async () => {
    const f = vi.fn(async () => json({ userID: 42, access: { user: { library: true, write: true } } }));
    await expect(checkKey({ kind: "user", id: "42" }, KEY, f as unknown as typeof fetch)).resolves.toBeUndefined();
    const readOnly = vi.fn(async () => json({ userID: 42, access: { user: { library: true } } }));
    await expect(checkKey({ kind: "user", id: "42" }, KEY, readOnly as unknown as typeof fetch)).rejects.toThrow(/only read/);
    await expect(checkKey({ kind: "user", id: "7" }, KEY, f as unknown as typeof fetch)).rejects.toThrow(/another Zotero account/);
    const group = vi.fn(async () => json({ userID: 42, access: { groups: { all: { library: true, write: true } } } }));
    await expect(checkKey({ kind: "group", id: "99" }, KEY, group as unknown as typeof fetch)).resolves.toBeUndefined();
    const refused = vi.fn(async () => json({}, {}, 403));
    await expect(checkKey({ kind: "user", id: "42" }, KEY, refused as unknown as typeof fetch)).rejects.toThrow(/refused the key/);
  });
});

describe("pulling changes", () => {
  it("reads the oldest changes first and resumes from just before the first one left", async () => {
    const versions = { ITEMAAAA: 12, ITEMBBBB: 10, ITEMCCCC: 15 };
    const f = vi.fn(async (url: string) => {
      if (url.includes("format=versions")) {
        expect(url).toContain("since=9");
        return json(versions, { "Last-Modified-Version": "20" });
      }
      const keys = new URL(url).searchParams.get("itemKey")!.split(",");
      return json(keys.map((k) => ({ key: k, version: versions[k as keyof typeof versions], data: { itemType: "journalArticle", title: k } })));
    });
    const r = await fetchChanges({ kind: "user", id: "42" }, KEY, 9, { max: 2, f: f as unknown as typeof fetch });
    expect(r.items.map((i) => i.key)).toEqual(["ITEMBBBB", "ITEMAAAA"]);
    expect(r).toMatchObject({ more: true, nextSince: 14 });
    const all = await fetchChanges({ kind: "user", id: "42" }, KEY, 9, { f: f as unknown as typeof fetch });
    expect(all).toMatchObject({ more: false, nextSince: 20 });
  });
});

const ref = (title: string, o: Partial<Ref> = {}): Ref => ({ type: "article-journal", title, authors: [], ...o });
const local = (o: Partial<LocalRow>): LocalRow => ({ id: "r1", ref: ref("Local"), tags: [], zoteroKey: null, zoteroVersion: null, zoteroSyncedAt: null, updatedAt: "2026-12-01T00:00:00Z", ...o });
const remote = (key: string, version: number, data: Record<string, unknown>): RemoteItem => ({ key, version, data: { itemType: "journalArticle", ...data } });

describe("what a pull does", () => {
  it("adds new items, updates linked ones, and skips unchanged ones", () => {
    const rows = [local({ id: "linked", zoteroKey: "KEYAAAAA", zoteroVersion: 3, zoteroSyncedAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:01Z", tags: ["mine"] }),
      local({ id: "same", zoteroKey: "KEYBBBBB", zoteroVersion: 8, zoteroSyncedAt: "2026-12-01T00:00:00Z" })];
    const p = planPull(rows, [remote("KEYAAAAA", 5, { title: "Updated", tags: [{ tag: "theirs" }] }), remote("KEYBBBBB", 8, { title: "Same" }), remote("KEYCCCCC", 9, { title: "New" }), remote("KEYDDDDD", 9, { itemType: "note" })]);
    expect(p.updates).toMatchObject([{ id: "linked", version: 5, ref: { title: "Updated" }, tags: ["mine", "theirs"] }]);
    expect(p.inserts.map((i) => i.ref.title)).toEqual(["New"]);
    expect(p.unchanged).toBe(1);
  });
  it("leaves a reference edited here since the last pull alone, and reports it", () => {
    const rows = [local({ id: "edited", zoteroKey: "KEYAAAAA", zoteroVersion: 3, zoteroSyncedAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-02T00:00:00Z" })];
    const p = planPull(rows, [remote("KEYAAAAA", 5, { title: "Theirs" })]);
    expect(p.conflicts).toEqual([{ id: "edited", key: "KEYAAAAA", version: 5 }]);
    expect(p.updates).toEqual([]);
  });
  it("matches an earlier one-off import by DOI instead of adding it twice, filling only blanks", () => {
    const rows = [local({ id: "old", ref: ref("Mine", { doi: "10.1000/abc", volume: "4" }) })];
    const p = planPull(rows, [remote("KEYAAAAA", 2, { title: "Theirs", DOI: "10.1000/ABC", volume: "9", issue: "2" })]);
    expect(p.inserts).toEqual([]);
    expect(p.links).toMatchObject([{ id: "old", key: "KEYAAAAA", ref: { title: "Mine", volume: "4", issue: "2" } }]);
  });
});
