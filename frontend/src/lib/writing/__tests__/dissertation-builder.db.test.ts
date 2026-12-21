import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";

let db: AdminDb;
beforeAll(async () => { db = await AdminDb.create(); }, 180_000);
afterAll(async () => { await db.close(); });

describe("dissertation builder migration", () => {
  it("adds the protocol version and source document to manuscripts and can be run twice", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270204090000_dissertation_builder.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
    const r = await db.pool.query("select column_name from information_schema.columns where table_name = 'manuscripts' and column_name in ('protocol_version_id', 'source_manuscript_id') order by 1");
    expect(r.rows.map((x) => x.column_name)).toEqual(["protocol_version_id", "source_manuscript_id"]);
  });
});
