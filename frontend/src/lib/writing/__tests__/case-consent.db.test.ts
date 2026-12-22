import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";

let db: AdminDb;
beforeAll(async () => { db = await AdminDb.create(); }, 180_000);
afterAll(async () => { await db.close(); });

describe("case consent migration", () => {
  it("adds the consent record to projects and can be run twice", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270205090000_case_consent.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
    const r = await db.pool.query("select column_name from information_schema.columns where table_name = 'studies' and column_name like 'case_consent%' order by 1");
    expect(r.rows.map((x) => x.column_name)).toEqual(["case_consent_confirmed_at", "case_consent_confirmed_by"]);
  });
});
