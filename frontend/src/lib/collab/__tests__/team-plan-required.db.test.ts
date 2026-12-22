import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";

// Migration 20270211090000: a new team can do nothing beyond its owner until its Team plan is active; older teams keep the starter limits.
const MIGRATION = path.resolve(__dirname, "../../../../../supabase/migrations/20270211090000_team_plan_required.sql");
let db: AdminDb;
beforeAll(async () => { db = await AdminDb.create(); }, 120_000);
afterAll(async () => { await db.close(); });

const ent = async (team: string) => (await db.pool.query("select public.team_entitlements($1) as e", [team])).rows[0].e;

describe("Team plan required", () => {
  it("gives a new team no guests, projects or storage until it subscribes", async () => {
    const owner = await db.user("owner-new@test.local");
    const team = await db.rpc<string>("team_create", { p_actor: owner, p_name: "New lab" });
    const e = await ent(team);
    expect(e).toMatchObject({ needs_plan: true, max_paid_seats: 1, max_guests: 0, max_projects: 0, max_storage_mb: 0 });
    await expect(db.pool.query("insert into public.studies (owner_id, title, team_id) values ($1, 'P', $2)", [owner, team])).rejects.toThrow(/team_project_limit/);
    const m = (await db.pool.query("select role, seat_type from public.team_memberships where team_id = $1", [team])).rows;
    expect(m).toEqual([{ role: "owner", seat_type: "paid" }]);
  });

  it("lets a team made before the change keep the starter limits, and is safe to run twice", async () => {
    const owner = await db.user("owner-old@test.local");
    const team = await db.rpc<string>("team_create", { p_actor: owner, p_name: "Old lab" });
    await db.pool.query("update public.teams set starter_allowed = true where id = $1", [team]);
    const sql = readFileSync(MIGRATION, "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
    expect(await ent(team)).toMatchObject({ needs_plan: false, max_guests: 2, max_projects: 3, max_storage_mb: 50 });
    const fresh = await db.rpc<string>("team_create", { p_actor: owner, p_name: "Newer lab" });
    expect((await ent(fresh)).needs_plan).toBe(true);
  });

  it("gives a team with an active Team plan the full limits", async () => {
    const owner = await db.user("owner-paid@test.local");
    const team = await db.rpc<string>("team_create", { p_actor: owner, p_name: "Paid lab" });
    await db.pool.query("insert into public.team_subscriptions (team_id, status, paid_seats, current_period_start, current_period_end) values ($1, 'active', 3, now(), now() + interval '30 days')", [team]);
    expect(await ent(team)).toMatchObject({ state: "active", needs_plan: false, max_paid_seats: 3, max_projects: 200 });
  });
});
