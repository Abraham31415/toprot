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

describe("cloud connections", () => {
  it("are hidden from every browser, even the owner's, and go with the account", async () => {
    const me = await h.person("Cloud owner");
    await db.pool.query("insert into cloud_connections (user_id, provider, refresh_token_sealed) values ($1, 'google', 'v1.x.y.z')", [me.id]);
    expect(await fails(h.as(me.id, "select * from cloud_connections"))).toMatch(/permission denied/);
    expect(await fails(db.pool.query("insert into cloud_connections (user_id, provider, refresh_token_sealed) values ($1, 'dropbox', 'v1.x.y.z')", [me.id]))).toMatch(/check/);
    await db.pool.query("delete from auth.users where id = $1", [me.id]);
    expect((await db.pool.query("select count(*) from cloud_connections where user_id = $1", [me.id])).rows[0].count).toBe("0");
  });
  it("can be run twice", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270131090000_cloud_connections.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
  });
});
