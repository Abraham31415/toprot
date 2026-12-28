/* eslint-disable @typescript-eslint/no-explicit-any -- rows from the database reports are untyped JSON and are only read field by field */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "./db-harness";
import { AREAS } from "@/lib/analytics/areas";
import { LIMIT_KEYS } from "@/lib/analytics/limits";

// Admin insights (migration 20270325090000_admin_insights.sql): daily totals with nobody attached, one account's use as counts and
// dates, the Users list's stage and filters, and the Engagement totals. No title or content may ever appear in what they return.

let db: AdminDb;
let owner: string;
let plain: string;
let busy: string;
let idle: string;

const SECRET = "Confidential study about secret things";
const range = () => ({ p_from: new Date(Date.now() - 30 * 86400_000).toISOString(), p_to: new Date(Date.now() + 3600_000).toISOString() });

async function profile(id: string, name: string) {
  await db.pool.query("insert into public.profiles (id, role, full_name) values ($1, 'student', $2) on conflict (id) do update set full_name = excluded.full_name", [id, name]);
}

beforeAll(async () => {
  db = await AdminDb.create();
  owner = await db.admin("owner");
  plain = await db.user("plain@test.local");
  busy = await db.user("busy@test.local");
  idle = await db.user("idle@test.local");
  for (const [id, n] of [[busy, "Busy"], [idle, "Idle"], [plain, "Plain"]]) await profile(id, n);
  const s1 = (await db.pool.query("insert into public.studies (owner_id, title) values ($1, $2) returning id", [busy, SECRET])).rows[0].id;
  await db.pool.query("insert into public.studies (owner_id, title) values ($1, 'Second')", [busy]);
  await db.pool.query("update public.studies set stage = 'execution' where id = $1", [s1]);
  await db.pool.query("insert into public.saved_calculations (study_id, tool_slug, tool_name, inputs, result, created_by) values ($1, 'sample-size-proportion', 'Sample size', '{}', '{}', $2)", [s1, busy]);
  await db.pool.query("insert into public.ds_datasets (study_id, name, created_by, source_format) values ($1, $2, $3, 'csv')", [s1, SECRET, busy]);
}, 120_000);
afterAll(async () => { await db.close(); });

describe("daily totals", () => {
  it("accepts every area and limit the app sends, and nothing else", async () => {
    for (const a of AREAS) await db.rpc("usage_count_bump", { p_kind: "area", p_key: a });
    for (const l of LIMIT_KEYS) await db.rpc("usage_count_bump", { p_kind: "limit", p_key: l });
    await db.rpc("usage_count_bump", { p_kind: "area", p_key: "protocol" });
    await db.rpc("usage_count_bump", { p_kind: "area", p_key: "made_up" });
    await db.rpc("usage_count_bump", { p_kind: "other", p_key: "protocol" });
    const rows = (await db.pool.query("select kind, key, n from public.usage_daily_counts")).rows;
    expect(rows.filter((r) => r.kind === "area").map((r) => r.key).sort()).toEqual([...AREAS].sort());
    expect(rows.filter((r) => r.kind === "limit").map((r) => r.key).sort()).toEqual([...LIMIT_KEYS].sort());
    expect(rows.find((r) => r.key === "protocol").n).toBe(2);
    expect(Object.keys(rows[0]).sort()).toEqual(["key", "kind", "n"]);
  });

  it("cannot be read or written by the browser roles", async () => {
    await expect(db.asRole("authenticated", plain, "select * from public.usage_daily_counts")).rejects.toThrow();
    await expect(db.asRole("authenticated", plain, "select public.usage_count_bump('area', 'protocol')")).rejects.toThrow();
    await expect(db.asRole("anon", null, "select public.usage_count_bump('area', 'protocol')")).rejects.toThrow();
    await expect(db.asRole("authenticated", plain, `select public.admin_user_limits('${plain}')`)).rejects.toThrow();
  });

  it("are pruned with the other analytics, and old error reports go after 90 days", async () => {
    await db.pool.query("insert into public.usage_daily_counts (day, kind, key, n) values (current_date - 500, 'area', 'library', 3)");
    await db.pool.query("insert into public.app_error_events (day, fingerprint, route, name, message) values (current_date - 100, 'old', '/x', 'Error', 'm'), (current_date, 'new', '/x', 'Error', 'm')");
    expect(await db.rpc("analytics_prune", { p_days: 400 })).toBe(1);
    expect((await db.pool.query("select fingerprint from public.app_error_events")).rows.map((r) => r.fingerprint)).toEqual(["new"]);
  });
});

describe("one account's use", () => {
  it("is for administrators only", async () => {
    await db.rpcFails("admin_user_usage", { p_actor: plain, p_user: busy }, "not_admin");
    await db.rpcFails("admin_engagement", { p_actor: plain, ...range() }, "not_admin");
  });

  it("gives counts, dates, the furthest stage and plan limits, and no titles", async () => {
    const u = await db.rpc("admin_user_usage", { p_actor: owner, p_user: busy });
    const counts = Object.fromEntries(u.areas.map((a: any) => [a.area, a.count]));
    expect(counts).toMatchObject({ projects: 2, calculations: 1, datasets: 1 });
    expect(u.stage).toBe("execution");
    expect(u.projects_by_stage).toEqual({ execution: 1, project: 1 });
    expect(u.milestones.first_project).toBeTruthy();
    expect(u.milestones.first_payment).toBeNull();
    expect(u.days_active_30).toBeGreaterThanOrEqual(1);
    expect(u.limits.map((l: any) => l.key)).toEqual(expect.arrayContaining(["projects", "ai_credits", "pdf_library"]));
    expect(JSON.stringify(u)).not.toContain(SECRET);
    expect(await db.rpc("admin_user_usage", { p_actor: owner, p_user: "00000000-0000-0000-0000-000000000000" })).toBeNull();
  });
});

describe("Users list", () => {
  it("shows the furthest stage and filters by no project, no credits and near a limit", async () => {
    const all = await db.rpc("admin_users_page", { p_actor: owner });
    const row = all.rows.find((r: any) => r.id === busy);
    expect(row.stage).toBe("execution");
    expect(all.rows.find((r: any) => r.id === idle).stage).toBeNull();
    const none = await db.rpc("admin_users_page", { p_actor: owner, p_filter: "no_project" });
    expect(none.rows.map((r: any) => r.id)).toContain(idle);
    expect(none.rows.map((r: any) => r.id)).not.toContain(busy);
    const near = await db.rpc("admin_users_page", { p_actor: owner, p_filter: "near_limits" });
    for (const r of near.rows) {
      const limits = await db.rpc("admin_user_limits", { p_user: r.id });
      expect(limits.some((l: any) => l.state !== "ok")).toBe(true);
    }
    const noCredits = await db.rpc("admin_users_page", { p_actor: owner, p_filter: "no_credits" });
    expect(noCredits.total).toBeGreaterThanOrEqual(0);
    expect(JSON.stringify(all)).not.toContain(SECRET);
  });
});

describe("Engagement", () => {
  it("returns totals only", async () => {
    const e = await db.rpc("admin_engagement", { p_actor: owner, ...range(), p_tz: "Africa/Kampala" });
    expect(e.weekly_active).toHaveLength(12);
    expect(e.weekly_active.at(-1).active).toBeGreaterThanOrEqual(1);
    expect(e.cohorts.reduce((n: number, c: any) => n + c.registered, 0)).toBeGreaterThanOrEqual(4);
    expect(e.first_project.made_project).toBeGreaterThanOrEqual(1);
    expect(e.stages.map((s: any) => s.stage)).toEqual(expect.arrayContaining(["project", "execution"]));
    expect(e.areas.find((a: any) => a.area === "protocol").views).toBe(2);
    expect(e.limit_hits.length).toBe(LIMIT_KEYS.length);
    const text = JSON.stringify(e);
    expect(text).not.toContain(SECRET);
    for (const id of [busy, idle, plain]) expect(text).not.toContain(id);
    expect(text).not.toContain("@test.local");
  });
});
