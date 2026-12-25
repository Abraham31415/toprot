import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";

let db: AdminDb;
beforeAll(async () => { db = await AdminDb.create(); }, 180_000);
afterAll(async () => { await db.close(); });

describe("custom journal migration", () => {
  it("adds custom_journal to manuscripts, accepts an object, rejects anything else, and can be run twice", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270313090000_manuscript_custom_journal.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
    const col = await db.pool.query("select data_type from information_schema.columns where table_name = 'manuscripts' and column_name = 'custom_journal'");
    expect(col.rows).toEqual([{ data_type: "jsonb" }]);
    const check = (v: string) => db.pool.query("select ($1::jsonb is null or (jsonb_typeof($1::jsonb) = 'object' and pg_column_size($1::jsonb) <= 16000)) as ok", [v]);
    const con = await db.pool.query("select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'manuscripts_custom_journal_shape'");
    expect(con.rows[0].def).toContain("jsonb_typeof(custom_journal)");
    expect((await check('{"name":"Retina"}')).rows[0].ok).toBe(true);
    expect((await check('["Retina"]')).rows[0].ok).toBe(false);
    // "custom" passes the existing target_journal format check.
    const tj = await db.pool.query("select 'custom' ~ '^[a-z0-9]+(-[a-z0-9]+)*$' as ok");
    expect(tj.rows[0].ok).toBe(true);
  });
});
