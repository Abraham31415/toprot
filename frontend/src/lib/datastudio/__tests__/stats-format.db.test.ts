import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// 20270126090000_ds_stata_spss.sql: datasets from Stata and SPSS files.
let db: AdminDb;
const { person, project } = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 120_000);
afterAll(async () => { await db.close(); });

describe("Stata and SPSS datasets", () => {
  it("accepts .dta and .sav as a dataset's source, and still refuses unknown formats", async () => {
    const owner = await person("Owner", "pro");
    const study = await project(owner.id);
    for (const f of ["dta", "sav", "form", "csv"]) await db.pool.query("insert into public.ds_datasets (study_id, name, source_format) values ($1, $2, $2)", [study, f]);
    await expect(db.pool.query("insert into public.ds_datasets (study_id, name, source_format) values ($1, 'x', 'por')", [study])).rejects.toThrow(/source_format/);
  });

  it("runs again safely", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270126090000_ds_stata_spss.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
  });
});
