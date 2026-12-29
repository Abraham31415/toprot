import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { FORMAT_ENTITLEMENT } from "../write";

// 20270228090000_ds_more_exports.sql: Excel, Stata, SPSS, R and the do-file on every plan that has the Python export.
// 20270328090000_ds_redcap_export.sql: REDCap on every plan that has the SPSS export.
let db: AdminDb;
beforeAll(async () => { db = await AdminDb.create(); }, 120_000);
afterAll(async () => { await db.close(); });

const plans = async (): Promise<Record<string, string[]>> => Object.fromEntries((await db.pool.query("select plan_key, exports from public.ds_plan_limits")).rows.map((r) => [r.plan_key as string, [...(r.exports as string[])].sort()]));
const NEW = ["do", "dta", "r", "redcap", "sav", "xlsx"];
const migration = (name: string) => readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations", name), "utf8");

describe("more dataset exports", () => {
  it("adds the new formats where Python is included and leaves Free on CSV", async () => {
    const p = await plans();
    for (const [key, ex] of Object.entries(p)) {
      if (ex.includes("python")) for (const f of NEW) expect(ex, key).toContain(f);
      else expect(ex.some((f) => NEW.includes(f)), key).toBe(false);
    }
    expect(p.free).toEqual(["csv"]);
  });
  it("allows every format of the export menu on the paid plans", async () => {
    const p = await plans();
    for (const plan of ["pro", "advanced", "team"]) expect(p[plan], plan).toEqual(expect.arrayContaining(Object.values(FORMAT_ENTITLEMENT)));
  });
  it("runs again without adding duplicates", async () => {
    const before = await plans();
    for (const name of ["20270228090000_ds_more_exports.sql", "20270328090000_ds_redcap_export.sql"]) { await db.pool.query(migration(name)); await db.pool.query(migration(name)); }
    const after = await plans();
    for (const ex of Object.values(after)) expect(new Set(ex).size).toBe(ex.length);
    expect(after).toEqual(before);
  });
  it("adds only REDCap, and only where SPSS is included", async () => {
    const before = await plans();
    await db.pool.query("update public.ds_plan_limits set exports = array_remove(exports, 'redcap')");
    await db.pool.query("update public.ds_plan_limits set exports = array['csv', 'python'] where plan_key = 'team'");
    await db.pool.query(migration("20270328090000_ds_redcap_export.sql"));
    expect(await plans()).toEqual({ ...before, team: ["csv", "python"] });
  });
});
