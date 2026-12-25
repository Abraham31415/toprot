import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// supabase/migrations/20261202090000_ds_account_storage.sql against a scratch Postgres with every migration applied.
let db: AdminDb;
const h = makeHelpers(() => db);
const SUM = "a".repeat(64);
const MB = 1048576, GB = 1073741824;

async function dataset(study: string, user: string, name = "Survey") {
  return (await db.pool.query("insert into public.ds_datasets (study_id, name, created_by, source_format) values ($1, $2, $3, 'csv') returning id", [study, name, user])).rows[0].id as string;
}
async function version(ds: string, study: string, bytes: number, no = 1) {
  await db.pool.query(
    `insert into public.ds_versions (dataset_id, study_id, version_no, storage_path, checksum, n_rows, n_cols, bytes, variables, engine_version)
     values ($1, $2, $3, 'p', $4, 10, 2, $5, '[]', 'test')`, [ds, study, no, SUM, bytes]);
}
const usage = (study: string) => db.rpc<{ scope: string; plan: string; project_bytes: number; account_bytes: number }>("ds_storage_usage", { p_study: study });

beforeAll(async () => { db = await AdminDb.create(); }, 180_000);
afterAll(async () => { await db.close(); });

describe("Data Studio limits", () => {
  it("sets account storage caps and merge rights per plan, with Team equal to Advanced", async () => {
    const rows = Object.fromEntries((await db.pool.query("select * from public.ds_plan_limits")).rows.map((r) => [r.plan_key, r]));
    expect(Number(rows.free.max_account_storage_bytes)).toBe(250 * MB);
    expect(Number(rows.pro.max_account_storage_bytes)).toBe(5 * GB);
    expect(Number(rows.advanced.max_account_storage_bytes)).toBe(20 * GB);
    expect(Number(rows.team.max_account_storage_bytes)).toBe(20 * GB); // 20270312090000_team_storage_20gb.sql
    expect([rows.free.can_combine, rows.pro.can_combine, rows.advanced.can_combine, rows.team.can_combine]).toEqual([false, true, true, true]);
    for (const k of ["max_datasets_per_project", "max_rows", "max_columns", "max_upload_bytes", "max_project_storage_bytes", "max_versions_per_dataset", "max_analyses_per_day", "method_tier"]) {
      expect(String(rows.team[k]), k).toBe(String(rows.advanced[k]));
    }
    expect(rows.team.exports).toEqual(rows.advanced.exports);
  });

  it("returns the new limits to the server", async () => {
    const o = await h.person("LimitsFree"); const s = await h.project(o.id);
    expect(await db.rpc("ds_project_limits", { p_study: s })).toMatchObject({ plan: "free", max_account_storage_bytes: 250 * MB, can_combine: false });
    const p = await h.person("LimitsPro", "pro"); const sp = await h.project(p.id);
    expect(await db.rpc("ds_project_limits", { p_study: sp })).toMatchObject({ plan: "pro", max_account_storage_bytes: 5 * GB, can_combine: true });
  });
});

describe("account-wide storage usage", () => {
  it("adds up every project the owner's plan governs, and leaves out deleted datasets", async () => {
    const o = await h.person("Usage");
    const s1 = await h.project(o.id); const s2 = await h.project(o.id);
    await version(await dataset(s1, o.id, "a"), s1, 100 * MB);
    const d2 = await dataset(s2, o.id, "b");
    await version(d2, s2, 120 * MB);
    await version(d2, s2, 29 * MB, 2);
    expect(await usage(s1)).toMatchObject({ scope: "personal", plan: "free", project_bytes: 100 * MB, account_bytes: 249 * MB });
    expect(await usage(s2)).toMatchObject({ project_bytes: 149 * MB, account_bytes: 249 * MB });
    await db.pool.query("update public.ds_datasets set deleted_at = now() where id = $1", [d2]);
    expect(await usage(s1)).toMatchObject({ account_bytes: 100 * MB });
    // Someone else's data never counts.
    const other = await h.person("Other"); const so = await h.project(other.id);
    await version(await dataset(so, other.id), so, 7 * MB);
    expect(await usage(s1)).toMatchObject({ account_bytes: 100 * MB });
  });

  it("counts an active team's projects against the team, not the owner", async () => {
    const owner = await h.person("TeamStore");
    const team = await db.rpc<string>("team_create", { p_actor: owner.id, p_name: "Storage lab" });
    await db.pool.query(`insert into public.team_subscriptions (team_id, status, paid_seats, current_period_start, current_period_end, billing_owner)
      values ($1, 'active', 3, now() - interval '1 day', now() + interval '29 days', $2)`, [team, owner.id]);
    const t1 = (await db.pool.query("insert into public.studies (owner_id, title, team_id) values ($1, 'T1', $2) returning id", [owner.id, team])).rows[0].id as string;
    const t2 = (await db.pool.query("insert into public.studies (owner_id, title, team_id) values ($1, 'T2', $2) returning id", [owner.id, team])).rows[0].id as string;
    const personal = await h.project(owner.id);
    await version(await dataset(t1, owner.id), t1, 3 * MB);
    await version(await dataset(t2, owner.id), t2, 4 * MB);
    await version(await dataset(personal, owner.id), personal, 5 * MB);
    expect(await usage(t1)).toMatchObject({ scope: "team", plan: "team", project_bytes: 3 * MB, account_bytes: 7 * MB });
    expect(await usage(personal)).toMatchObject({ scope: "personal", account_bytes: 5 * MB });
    expect(await db.rpc("ds_project_limits", { p_study: t1 })).toMatchObject({ max_account_storage_bytes: 20 * GB, can_combine: true });
  });

  it("is callable by the server only", async () => {
    const o = await h.person("Grants"); const s = await h.project(o.id);
    let err = "";
    try { await h.as(o.id, `select public.ds_storage_usage('${s}')`); } catch (e) { err = (e as Error).message; }
    expect(err).toMatch(/permission denied/);
  });
});
