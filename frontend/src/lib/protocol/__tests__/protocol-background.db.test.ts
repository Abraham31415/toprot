import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// 20270109090000_protocol_background.sql: background (jsonb) and scope on protocol versions, saved, snapshotted and restored like
// every other protocol field.
let db: AdminDb;
const { person, project, asWrite } = makeHelpers(() => db);

beforeAll(async () => { db = await AdminDb.create(); }, 120_000);
afterAll(async () => { await db.close(); });

const draftOf = async (study: string) =>
  (await db.pool.query("select id from public.protocol_versions where study_id = $1 and status = 'draft'", [study])).rows[0].id as string;
const row = async (version: string) =>
  (await db.pool.query("select background, scope from public.protocol_versions where id = $1", [version])).rows[0];

describe("protocol background and scope", () => {
  it("starts empty", async () => {
    const owner = await person("Owner");
    const v = await draftOf(await project(owner.id));
    expect(await row(v)).toEqual({ background: {}, scope: null });
  });

  it("saves through save_protocol_section, with compare-and-set on the stored value", async () => {
    const owner = await person("Owner");
    const v = await draftOf(await project(owner.id));
    const bg = { known: "Earlier studies", refs: { known: ["r1"] } };
    const [ok] = await asWrite(owner.id, "select public.save_protocol_section($1, $2::jsonb, $3::jsonb) as r",
      [v, JSON.stringify({ background: {}, scope: null }), JSON.stringify({ background: bg, scope: "Two clinics, 2027" })]);
    expect(ok.r).toEqual({ ok: true });
    expect(await row(v)).toEqual({ background: bg, scope: "Two clinics, 2027" });
    // A second editor starting from the old value is refused, not overwritten.
    const [stale] = await asWrite(owner.id, "select public.save_protocol_section($1, $2::jsonb, $3::jsonb) as r",
      [v, JSON.stringify({ background: {} }), JSON.stringify({ background: { known: "Other" } })]);
    expect(stale.r.ok).toBe(false);
  });

  it("includes both in snapshots and restores them", async () => {
    const owner = await person("Owner");
    const v = await draftOf(await project(owner.id));
    await db.pool.query("update public.protocol_versions set background = '{\"gap\": \"No local data\"}', scope = 'Adults' where id = $1", [v]);
    const [{ id: snap }] = await asWrite(owner.id, "select public.snapshot_protocol($1, 'Before') as id", [v]);
    const content = (await db.pool.query("select content from public.protocol_snapshots where id = $1", [snap])).rows[0].content;
    expect(content).toMatchObject({ background: { gap: "No local data" }, scope: "Adults" });
    await db.pool.query("update public.protocol_versions set background = '{}', scope = null where id = $1", [v]);
    await asWrite(owner.id, "select public.restore_protocol_snapshot($1)", [snap]);
    expect(await row(v)).toEqual({ background: { gap: "No local data" }, scope: "Adults" });
  });

  it("refuses a background that is not an object, and runs again safely", async () => {
    const owner = await person("Owner");
    const v = await draftOf(await project(owner.id));
    await expect(db.pool.query("update public.protocol_versions set background = '[]' where id = $1", [v])).rejects.toThrow(/background_check/);
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270109090000_protocol_background.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
  });
});
