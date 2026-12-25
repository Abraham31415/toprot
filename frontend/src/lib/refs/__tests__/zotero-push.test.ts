import { beforeAll, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sealSecret } from "@/lib/crypto/secrets";
import { mergeExtra, refToZotero, compareFields } from "../zotero-write";
import { pushPreview, pushToZotero, resolveConflict, settleDeletions } from "../zotero-push";
import type { ZoteroConnection } from "../zotero-pull";
import type { Ref } from "../model";

const ref = (p: Partial<Ref> = {}): Ref => ({ type: "article-journal", title: "Trachoma in Uganda", authors: [{ family: "Okello", given: "J" }], year: 2021, journal: "Eye", volume: "3", issue: "2", pages: "10-15", ...p });

describe("turning a reference into Zotero fields", () => {
  it("sends only the fields the item type has", () => {
    const art = refToZotero(ref({ doi: "10.5555/abc", pmid: "123" }));
    expect(art).toMatchObject({ itemType: "journalArticle", title: "Trachoma in Uganda", publicationTitle: "Eye", DOI: "10.5555/abc", date: "2021", extra: "PMID: 123" });
    expect(art.creators).toEqual([{ creatorType: "author", lastName: "Okello", firstName: "J" }]);
    const book = refToZotero(ref({ type: "book", doi: "10.5555/b", publisher: "Fountain" }));
    expect(book.itemType).toBe("book");
    expect(book).not.toHaveProperty("DOI");
    expect(book).not.toHaveProperty("publicationTitle");
    expect(book.extra).toBe("DOI: 10.5555/b");
    expect(book.publisher).toBe("Fountain");
  });
  it("keeps the Zotero item's own type, other Extra lines and other creators", () => {
    const current = { itemType: "preprint", title: "x", extra: "Citation Key: ok21\nPMID: 999", creators: [{ creatorType: "translator", lastName: "T", firstName: "A" }, { creatorType: "author", lastName: "Old", firstName: "" }] };
    const out = refToZotero(ref({ pmid: "123" }), current);
    expect(out.itemType).toBe("preprint");
    expect(out.extra).toBe("Citation Key: ok21\nPMID: 123");
    expect(out.creators).toEqual([{ creatorType: "author", lastName: "Okello", firstName: "J" }, { creatorType: "translator", lastName: "T", firstName: "A" }]);
    expect(out).not.toHaveProperty("publicationTitle");
  });
  it("drops an old DOI line once the item type has a DOI field", () => {
    expect(mergeExtra("DOI: 10.1/old\nNote", "10.5555/new", undefined, false)).toBe("Note");
  });
  it("sends a book's ISBN and edition, and never wipes ISBNs Zotero holds", () => {
    const book = refToZotero(ref({ type: "book", isbn: "9780306406157", edition: "3rd" }));
    expect(book).toMatchObject({ itemType: "book", ISBN: "9780306406157", edition: "3rd" });
    expect(refToZotero(ref({ type: "chapter", isbn: "9780306406157" }))).toMatchObject({ itemType: "bookSection", ISBN: "9780306406157" });
    expect(refToZotero(ref())).not.toHaveProperty("ISBN");
    // Zotero lists two ISBNs, ToProt holds the first: Zotero's value is kept. ToProt has none: Zotero's value is kept too.
    const current = { itemType: "book", title: "x", ISBN: "978-0-306-40615-7 0-306-40615-2", edition: "2nd" };
    expect(refToZotero(ref({ type: "book", isbn: "9780306406157" }), current)).toMatchObject({ ISBN: current.ISBN, edition: "2nd" });
    expect(refToZotero(ref({ type: "book" }), current)).toMatchObject({ ISBN: current.ISBN, edition: "2nd" });
    expect(refToZotero(ref({ type: "book", isbn: "0306406152" }), current).ISBN).toBe("0306406152");
  });
  it("lists the fields compared side by side", () => {
    const f = compareFields(ref({ doi: "10.5555/abc" }));
    expect(f.find((x) => x.label === "Authors")?.value).toBe("Okello, J");
    expect(f.find((x) => x.label === "Volume, issue, pages")?.value).toBe("3 (2) 10-15");
  });
});

// A small stand-in for the Supabase client: enough of select/update/delete with eq/in/order/limit/maybeSingle.
type Rec = Record<string, unknown>;
function fakeDb(tables: Record<string, Rec[]>) {
  const from = (t: string) => {
    let op: "select" | "update" | "delete" = "select"; let patch: Rec = {};
    const filters: ((r: Rec) => boolean)[] = []; let lim = Infinity;
    const rows = () => (tables[t] ??= []).filter((r) => filters.every((f) => f(r)));
    const run = () => {
      if (op === "update") { for (const r of rows()) Object.assign(r, patch); return { data: null, error: null }; }
      if (op === "delete") { const gone = new Set(rows()); tables[t] = tables[t].filter((r) => !gone.has(r)); return { data: null, error: null }; }
      return { data: rows().slice(0, lim).map((r) => ({ ...r })), error: null };
    };
    const q = {
      select: () => q, update: (p: Rec) => { op = "update"; patch = p; return q; }, delete: () => { op = "delete"; return q; },
      eq: (k: string, v: unknown) => { filters.push((r) => r[k] === v); return q; },
      in: (k: string, vs: unknown[]) => { filters.push((r) => vs.includes(r[k])); return q; },
      order: () => q, limit: (n: number) => { lim = n; return q; },
      maybeSingle: async () => { const d = run().data as Rec[]; return { data: d[0] ?? null, error: null }; },
      then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej),
    };
    return q;
  };
  return { from } as unknown as SupabaseClient;
}

const old = "2026-12-01T00:00:00.000Z", later = "2026-12-02T00:00:00.000Z";
const row = (id: string, p: Rec = {}): Rec => ({ id, study_id: "S", doi: null, pmid: null, authors: ["Okello J"], title: `Ref ${id}`, journal: "Eye", year: 2021, volume: null, issue: null, pages: null, tags: [], source: "manual", zotero_key: null, zotero_library: null, zotero_version: null, zotero_synced_at: null, zotero_conflict_version: null, updated_at: old, ...p });
const linked = (id: string, key: string, p: Rec = {}) => row(id, { zotero_key: key, zotero_library: "users/42", zotero_version: 5, zotero_synced_at: old, ...p });
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });

let conn: ZoteroConnection;
beforeAll(() => {
  process.env.SECRETS_KEY = Buffer.alloc(32, 7).toString("base64");
  conn = { study_id: "S", library_kind: "user", library_id: "42", collection_key: "COLL1234", target_collection_id: null, api_key_sealed: sealSecret("A".repeat(24)), auto_pull: false, last_version: 0, last_synced_at: null };
});

describe("sending to Zotero", () => {
  it("previews new, edited, both-changed and deleted references", async () => {
    const db = fakeDb({
      study_references: [row("new"), linked("same", "ITEMAAAA"), linked("edited", "ITEMBBBB", { updated_at: later }), linked("clash", "ITEMCCCC", { zotero_conflict_version: 9 })],
      zotero_pending_deletions: [{ study_id: "S", zotero_library: "users/42", zotero_key: "ITEMDDDD", title: "Gone" }],
    });
    expect(await pushPreview(db, conn)).toEqual({ toCreate: 1, toUpdate: 1, conflicts: [{ id: "clash", title: "Ref clash" }], deletions: [{ key: "ITEMDDDD", title: "Gone" }] });
  });

  it("creates new items in the collection and updates edited ones only when Zotero has not changed them", async () => {
    const tables = { study_references: [row("new", { tags: ["eye"] }), linked("edited", "ITEMBBBB", { updated_at: later }), linked("moved", "ITEMEEEE", { updated_at: later })] };
    const db = fakeDb(tables);
    const calls: { url: string; init?: RequestInit }[] = [];
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (init?.method === "POST") { expect(JSON.parse(String(init.body))[0]).toMatchObject({ collections: ["COLL1234"], tags: [{ tag: "eye" }], title: "Ref new" }); return json({ successful: { 0: { key: "ITEMNEW1", version: 11 } } }); }
      if (url.includes("ITEMBBBB") && !init?.method) return json({ key: "ITEMBBBB", version: 5, data: { itemType: "journalArticle", title: "Ref edited" } });
      if (url.includes("ITEMEEEE") && !init?.method) return json({ key: "ITEMEEEE", version: 8, data: { itemType: "journalArticle", title: "Changed there" } });
      if (init?.method === "PATCH") { expect((init.headers as Record<string, string>)["If-Unmodified-Since-Version"]).toBe("5"); return new Response(null, { status: 204, headers: { "Last-Modified-Version": "12" } }); }
      throw new Error(url);
    });
    expect(await pushToZotero(db, conn, f as unknown as typeof fetch)).toEqual({ created: 1, updated: 1, conflicts: 1, gone: 0 });
    const by = (id: string) => tables.study_references.find((r) => r.id === id)!;
    expect(by("new")).toMatchObject({ zotero_key: "ITEMNEW1", zotero_library: "users/42", zotero_version: 11 });
    expect(by("edited")).toMatchObject({ zotero_version: 12, zotero_conflict_version: null });
    expect(by("moved")).toMatchObject({ zotero_conflict_version: 8, zotero_version: 5 });
    expect(calls.filter((c) => c.init?.method === "PATCH")).toHaveLength(1);
  });

  it("keeps the chosen version in both places", async () => {
    const tables = { study_references: [linked("clash", "ITEMCCCC", { zotero_conflict_version: 8, title: "Mine" })] };
    const db = fakeDb(tables);
    const remote = json({ key: "ITEMCCCC", version: 8, data: { itemType: "journalArticle", title: "Theirs", creators: [{ creatorType: "author", lastName: "Akello", firstName: "M" }], date: "2020" } });
    const takeTheirs = vi.fn(async () => remote.clone());
    expect(await resolveConflict(db, conn, "clash", "zotero", takeTheirs as unknown as typeof fetch)).toBe("done");
    expect(tables.study_references[0]).toMatchObject({ title: "Theirs", year: 2020, zotero_version: 8, zotero_conflict_version: null });

    tables.study_references[0] = linked("clash", "ITEMCCCC", { zotero_conflict_version: 8, title: "Mine" });
    const keepMine = vi.fn(async (_u: string, init?: RequestInit) => init?.method === "PATCH" ? (expect(JSON.parse(String(init.body)).title).toBe("Mine"), new Response(null, { status: 204, headers: { "Last-Modified-Version": "9" } })) : remote.clone());
    expect(await resolveConflict(db, conn, "clash", "toprot", keepMine as unknown as typeof fetch)).toBe("done");
    expect(tables.study_references[0]).toMatchObject({ title: "Mine", zotero_version: 9, zotero_conflict_version: null });

    const changedAgain = vi.fn(async (_u: string, init?: RequestInit) => init?.method === "PATCH" ? new Response(null, { status: 412 }) : remote.clone());
    tables.study_references[0].zotero_conflict_version = 8;
    expect(await resolveConflict(db, conn, "clash", "toprot", changedAgain as unknown as typeof fetch)).toBe("changed");

    const deleted = vi.fn(async () => new Response(null, { status: 404 }));
    expect(await resolveConflict(db, conn, "clash", "zotero", deleted as unknown as typeof fetch)).toBe("gone");
    expect(tables.study_references[0]).toMatchObject({ title: "Mine", zotero_key: null, zotero_library: null });
  });

  it("trashes deleted items only when asked, and otherwise just stops asking", async () => {
    const pending = () => [{ study_id: "S", zotero_library: "users/42", zotero_key: "ITEMDDDD", title: "Gone" }, { study_id: "S", zotero_library: "users/42", zotero_key: "ITEMFFFF", title: "Gone 2" }];
    const tables: Record<string, Rec[]> = { zotero_pending_deletions: pending() };
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") { expect(JSON.parse(String(init.body))).toEqual({ deleted: 1 }); return new Response(null, { status: 204, headers: { "Last-Modified-Version": "30" } }); }
      expect(url).toContain("includeTrashed=1");
      return json({ ITEMDDDD: 20 });
    });
    expect(await settleDeletions(fakeDb(tables), conn, ["ITEMDDDD", "NOTMINE1"], "trash", f as unknown as typeof fetch)).toBe(1);
    expect(tables.zotero_pending_deletions.map((d) => d.zotero_key)).toEqual(["ITEMFFFF"]);
    const none = vi.fn();
    expect(await settleDeletions(fakeDb(tables), conn, ["ITEMFFFF"], "keep", none as unknown as typeof fetch)).toBe(1);
    expect(none).not.toHaveBeenCalled();
    expect(tables.zotero_pending_deletions).toEqual([]);
  });
});
