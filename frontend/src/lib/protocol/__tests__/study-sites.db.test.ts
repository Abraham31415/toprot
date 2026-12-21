import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// 20270112090000_study_sites.sql: protocol_versions.sites, saved, snapshotted and restored like other protocol fields.
let db: AdminDb;
const { person, project, asWrite } = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 120_000);
afterAll(async () => { await db.close(); });

const draftOf = async (study: string) =>
  (await db.pool.query("select id from public.protocol_versions where study_id = $1 and status = 'draft'", [study])).rows[0].id as string;

describe("study sites", () => {
  it("saves the sites and the first site's name together, then snapshots and restores them", async () => {
    const owner = await person("Owner");
    const v = await draftOf(await project(owner.id));
    const sites = [{ name: "Mulago Hospital", country: "UG", city: "Kampala", sample_size: 200 }, { name: "Kenyatta Hospital", country: "KE" }];
    const [ok] = await asWrite(owner.id, "select public.save_protocol_section($1, $2::jsonb, $3::jsonb) as r",
      [v, JSON.stringify({ site: null, sites: [] }), JSON.stringify({ site: "Mulago Hospital", sites })]);
    expect(ok.r).toEqual({ ok: true });
    const [{ id: snap }] = await asWrite(owner.id, "select public.snapshot_protocol($1, 'Before') as id", [v]);
    await db.pool.query("update public.protocol_versions set sites = '[]', site = null where id = $1", [v]);
    await asWrite(owner.id, "select public.restore_protocol_snapshot($1)", [snap]);
    expect((await db.pool.query("select site, sites from public.protocol_versions where id = $1", [v])).rows[0]).toEqual({ site: "Mulago Hospital", sites });
  });

  it("refuses a sites value that is not a list, and runs again safely", async () => {
    const owner = await person("Owner");
    const v = await draftOf(await project(owner.id));
    await expect(db.pool.query("update public.protocol_versions set sites = '{}' where id = $1", [v])).rejects.toThrow(/sites_check|array length/);
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270112090000_study_sites.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
  });
});
