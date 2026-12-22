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

describe("cloud links", () => {
  it("are seen only by the person whose cloud holds the copy, and go with the document", async () => {
    const owner = await h.person("LinkOwner", "pro");
    const editor = await h.person("LinkEditor");
    const study = await h.project(owner.id);
    await h.join(owner.id, study, editor, "editor");
    const ms = (await db.pool.query("insert into manuscripts (study_id, title) values ($1, 'Paper') returning id", [study])).rows[0].id;
    await db.pool.query("insert into cloud_links (manuscript_id, study_id, user_id, provider, file_id) values ($1, $2, $3, 'google', 'abcdefghijk')", [ms, study, owner.id]);
    expect(await h.as(owner.id, "select provider from cloud_links")).toEqual([{ provider: "google" }]);
    expect(await h.as(editor.id, "select provider from cloud_links")).toEqual([]);
    expect(await fails(h.asWrite(owner.id, "update cloud_links set cloud_version = 'x'"))).toMatch(/permission denied/);
    expect(await fails(db.pool.query("insert into cloud_links (manuscript_id, study_id, user_id, provider, file_id, web_url) values ($1, $2, $3, 'microsoft', 'A1', 'javascript:alert(1)')", [ms, study, owner.id]))).toMatch(/check/);
    await db.pool.query("delete from manuscripts where id = $1", [ms]);
    expect((await db.pool.query("select count(*) from cloud_links where manuscript_id = $1", [ms])).rows[0].count).toBe("0");
  });
  it("can be run twice", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270202090000_cloud_links.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
  });
});
