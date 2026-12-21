import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// 20270113090000_objective_sample_sizes.sql: protocol_versions.objective_sample_sizes, saved, snapshotted and restored like other fields.
let db: AdminDb;
const { person, project, asWrite } = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 120_000);
afterAll(async () => { await db.close(); });

const draftOf = async (study: string) =>
  (await db.pool.query("select id from public.protocol_versions where study_id = $1 and status = 'draft'", [study])).rows[0].id as string;
const REF = "11111111-1111-4111-8111-111111111111";

describe("sample size per objective", () => {
  it("saves the calculations with the study's size, then snapshots and restores them", async () => {
    const owner = await person("Owner");
    const v = await draftOf(await project(owner.id));
    const sizes = { calcs: { [REF]: { method: "single_proportion", inputs: { p: 0.5, d: 0.05, conf: 0.95 } } }, adjust: { nonresponse: 0.1, deff: 1, population: 0 } };
    const [ok] = await asWrite(owner.id, "select public.save_protocol_section($1, $2::jsonb, $3::jsonb) as r",
      [v, JSON.stringify({ objective_sample_sizes: {}, calculated_sample_size: null }), JSON.stringify({ objective_sample_sizes: sizes, calculated_sample_size: 428 })]);
    expect(ok.r).toEqual({ ok: true });
    const [{ id: snap }] = await asWrite(owner.id, "select public.snapshot_protocol($1, 'Before') as id", [v]);
    await db.pool.query("update public.protocol_versions set objective_sample_sizes = '{}', calculated_sample_size = null where id = $1", [v]);
    await asWrite(owner.id, "select public.restore_protocol_snapshot($1)", [snap]);
    expect((await db.pool.query("select objective_sample_sizes, calculated_sample_size from public.protocol_versions where id = $1", [v])).rows[0])
      .toEqual({ objective_sample_sizes: sizes, calculated_sample_size: 428 });
  });

  it("refuses a value that is not an object, and runs again safely", async () => {
    const owner = await person("Owner");
    const v = await draftOf(await project(owner.id));
    await expect(db.pool.query("update public.protocol_versions set objective_sample_sizes = '[]' where id = $1", [v])).rejects.toThrow(/objective_sample_sizes_check/);
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270113090000_objective_sample_sizes.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
  });
});
