import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";

let db: AdminDb;
beforeAll(async () => { db = await AdminDb.create(); }, 180_000);
afterAll(async () => { await db.close(); });

describe("linked figures migration", () => {
  it("adds the objective to saved charts and can be run twice", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270203090000_linked_figures.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
    const r = await db.pool.query("select data_type from information_schema.columns where table_name = 'ds_charts' and column_name = 'objective_ref'");
    expect(r.rows).toEqual([{ data_type: "uuid" }]);
  });
});
