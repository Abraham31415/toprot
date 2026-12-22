import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "./db-harness";

// 20270125090000_admin_plan_limits.sql: administrators read and change plan limits, within ranges, with a reason, in the audit log.
let db: AdminDb;
beforeAll(async () => { db = await AdminDb.create(); }, 120_000);
afterAll(async () => { await db.close(); });

describe("admin plan limits", () => {
  it("reads all three areas and changes a limit with an audit entry", async () => {
    const owner = await db.admin("owner");
    const all = await db.rpc<Record<string, { plan_key: string }[]>>("admin_plan_limits", { p_actor: owner });
    expect(all.data_collection.map((r) => r.plan_key)).toContain("free");
    expect(all.pdf_library.length).toBeGreaterThan(0);
    await db.rpc("admin_set_plan_limit", { p_actor: owner, p_area: "data_collection", p_plan: "free", p_column: "max_responses_per_month", p_value: 150, p_reason: "Pilot with partner clinics" });
    await db.rpc("admin_set_plan_limit", { p_actor: owner, p_area: "data_collection", p_plan: "pro", p_column: "max_open_forms", p_value: null, p_reason: "No form limit for Pro" });
    await db.rpc("admin_set_plan_limit", { p_actor: owner, p_area: "data_collection", p_plan: "free", p_column: "live_datasets", p_value: 1, p_reason: "Trying live datasets" });
    const row = (await db.pool.query("select max_responses_per_month, live_datasets from public.dc_plan_limits where plan_key = 'free'")).rows[0];
    expect(row).toEqual({ max_responses_per_month: 150, live_datasets: true });
    const audit = (await db.pool.query("select target_id, details from public.admin_audit_log where action = 'plan_limit.change' order by id")).rows;
    expect(audit[0]).toMatchObject({ target_id: "data_collection.free.max_responses_per_month", details: { old: 100, new: 150 } });
  });

  it("refuses other columns, out-of-range values, missing reasons and non-administrators", async () => {
    const owner = await db.admin("owner");
    const call = (args: Record<string, unknown>) => db.rpc("admin_set_plan_limit", { p_actor: owner, p_area: "pdf_library", p_plan: "free", p_column: "max_file_bytes", p_value: 10485760, p_reason: "A valid reason here", ...args });
    await expect(call({ p_column: "plan_key" })).rejects.toThrow(/setting_not_editable/);
    await expect(call({ p_value: 999999999 })).rejects.toThrow(/invalid_value/);
    await expect(call({ p_value: null })).rejects.toThrow(/invalid_value/);
    await expect(call({ p_reason: "short" })).rejects.toThrow(/reason_required/);
    await expect(call({ p_plan: "nope" })).rejects.toThrow(/plan_not_found/);
    const plain = await db.user("plain-limits@test.local");
    await expect(db.rpc("admin_plan_limits", { p_actor: plain })).rejects.toThrow();
  });

  it("runs again safely", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270125090000_admin_plan_limits.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
  });
});
