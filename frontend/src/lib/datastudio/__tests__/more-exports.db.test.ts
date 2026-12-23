import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";

// 20270228090000_ds_more_exports.sql: Excel, Stata, SPSS, R and the do-file on every plan that has the Python export.
let db: AdminDb;
beforeAll(async () => { db = await AdminDb.create(); }, 120_000);
afterAll(async () => { await db.close(); });

const plans = async (): Promise<Record<string, string[]>> => Object.fromEntries((await db.pool.query("select plan_key, exports from public.ds_plan_limits")).rows.map((r) => [r.plan_key as string, [...(r.exports as string[])].sort()]));
const NEW = ["do", "dta", "r", "sav", "xlsx"];

describe("more dataset exports", () => {
  it("adds the new formats where Python is included and leaves Free on CSV", async () => {
    const p = await plans();
    for (const [key, ex] of Object.entries(p)) {
      if (ex.includes("python")) for (const f of NEW) expect(ex, key).toContain(f);
      else expect(ex.some((f) => NEW.includes(f)), key).toBe(false);
    }
    expect(p.free).toEqual(["csv"]);
  });
  it("runs again without adding duplicates", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270228090000_ds_more_exports.sql"), "utf8");
    await db.pool.query(sql); await db.pool.query(sql);
    for (const ex of Object.values(await plans())) expect(new Set(ex).size).toBe(ex.length);
  });
});
