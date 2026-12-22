import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// 20270207090000_ds_checks.sql: a dataset's data checks.
let db: AdminDb;
const { person, project } = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 120_000);
afterAll(async () => { await db.close(); });

describe("dataset checks", () => {
  it("starts empty, keeps a list of rules and refuses anything else", async () => {
    const owner = await person("Owner");
    const study = await project(owner.id);
    const ds = (await db.pool.query("insert into public.ds_datasets (study_id, name, created_by) values ($1, 'Survey', $2) returning id, checks", [study, owner.id])).rows[0];
    expect(ds.checks).toEqual([]);
    await db.pool.query("update public.ds_datasets set checks = $2::jsonb where id = $1", [ds.id, JSON.stringify([{ id: "a", name: "Dates", expr: "b >= a" }])]);
    await expect(db.pool.query("update public.ds_datasets set checks = '{}'::jsonb where id = $1", [ds.id])).rejects.toThrow(/ds_datasets_checks_check/);
    await expect(db.pool.query("update public.ds_datasets set checks = $2::jsonb where id = $1", [ds.id, JSON.stringify(Array.from({ length: 101 }, (_, i) => ({ id: String(i) })))])).rejects.toThrow(/ds_datasets_checks_check/);
  });

  it("runs again safely", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270207090000_ds_checks.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
  });
});
