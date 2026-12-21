import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

let db: AdminDb;
const h = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 180_000);
afterAll(async () => { await db.close(); });
const fails = async (p: Promise<unknown>) => { try { await p; return ""; } catch (e) { return (e as Error).message; } };

describe("Zotero connections", () => {
  it("are hidden from every browser, even the project owner's", async () => {
    const owner = await h.person("Owner");
    const study = await h.project(owner.id);
    await db.pool.query("insert into zotero_connections (study_id, connected_by, library_kind, library_id, api_key_sealed) values ($1, $2, 'user', '42', 'v1.x.y.z')", [study, owner.id]);
    expect(await fails(h.as(owner.id, "select * from zotero_connections"))).toMatch(/permission denied/);
    expect(await fails(h.asWrite(owner.id, "update zotero_connections set auto_pull = true"))).toMatch(/permission denied/);
  });
  it("link each Zotero item to one reference per project, with well-formed keys", async () => {
    const owner = await h.person("Owner2");
    const study = await h.project(owner.id);
    const add = (key: string, lib = "users/42") => db.pool.query("insert into study_references (study_id, identifier_type, title, zotero_library, zotero_key) values ($1, 'manual', 't', $2, $3)", [study, lib, key]);
    await add("ABCD1234");
    expect(await fails(add("ABCD1234"))).toMatch(/study_references_zotero_item_idx/);
    await add("ABCD1234", "groups/7");
    expect(await fails(add("bad"))).toMatch(/study_references_zotero_key_check/);
  });
  it("can be run twice", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270129090000_zotero_sync.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
  });
});
