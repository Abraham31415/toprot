/* eslint-disable @typescript-eslint/no-explicit-any -- rows from the scratch database are untyped */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers, type Person } from "./helpers";

// 20270224090000_team_documents_shared_storage.sql: team documents count in the same storage total as the team's projects.
let db: AdminDb;
const { person, project } = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 120_000);
afterAll(async () => { await db.close(); });

const MB = 1048576;
const PDF = "application/pdf";
async function activeTeam(owner: Person) {
  const team = await db.rpc<string>("team_create", { p_actor: owner.id, p_name: "Lab" });
  await db.pool.query(
    "insert into public.team_subscriptions (team_id, status, paid_seats, current_period_start, current_period_end) values ($1, 'active', 5, now() - interval '1 day', now() + interval '20 days')",
    [team]);
  return team;
}
const register = (actor: string, team: string, size: number, name = "file.pdf") =>
  db.rpc<{ id: string }>("team_doc_register", { p_actor: actor, p_team: team, p_name: name, p_mime: PDF, p_size: size, p_study: null });
const usage = (team: string) => db.rpc<any>("team_storage_usage", { p_team: team });

describe("team documents in the shared storage total", () => {
  it("adds team documents to a team project's total and the team's total", async () => {
    const owner = await person("Owner", "pro");
    const team = await activeTeam(owner);
    const study = await project(owner.id);
    await db.rpc("team_project_move", { p_actor: owner.id, p_study: study, p_team: team });
    await register(owner.id, team, 3 * MB);
    const s = await db.rpc<any>("ds_storage_usage", { p_study: study });
    expect(s.scope).toBe("team");
    expect(Number(s.document_bytes)).toBe(3 * MB);
    const u = await usage(team);
    expect(u.scope).toBe("shared");
    expect(Number(u.used_bytes)).toBe(3 * MB);
    const limit = (await db.pool.query("select max_account_storage_bytes as b from public.ds_plan_limits where plan_key = 'team'")).rows[0].b;
    expect(Number(u.limit_bytes)).toBe(Number(limit));
    const o = await db.rpc<any>("team_overview", { p_actor: owner.id, p_team: team });
    expect(Number(o.stats.storage_bytes)).toBe(3 * MB);
    expect(o.stats.storage_scope).toBe("shared");
  });

  it("allows files up to 25 MB and refuses an upload past the shared total", async () => {
    const owner = await person("Owner", "pro");
    const team = await activeTeam(owner);
    await register(owner.id, team, 20 * MB);
    await expect(register(owner.id, team, 26 * MB)).rejects.toThrow(/invalid_document/);
    const prev = (await db.pool.query("select max_account_storage_bytes as b from public.ds_plan_limits where plan_key = 'team'")).rows[0].b;
    await db.pool.query("update public.ds_plan_limits set max_account_storage_bytes = $1 where plan_key = 'team'", [30 * MB]);
    try {
      await expect(register(owner.id, team, 15 * MB)).rejects.toThrow(/storage_full/);
      await register(owner.id, team, 5 * MB);
    } finally {
      await db.pool.query("update public.ds_plan_limits set max_account_storage_bytes = $1 where plan_key = 'team'", [prev]);
    }
  });

  it("keeps the old team document cap when the team has no plan", async () => {
    const owner = await person("Owner", "pro");
    const team = await db.rpc<string>("team_create", { p_actor: owner.id, p_name: "Starter" });
    await db.pool.query("update public.teams set starter_allowed = true where id = $1", [team]);
    const u = await usage(team);
    expect(u.scope).toBe("team_documents");
    const cap = (await db.pool.query("select value from public.team_limits where plan_key = 'unsubscribed' and limit_key = 'max_storage_mb'")).rows[0].value;
    expect(Number(u.limit_bytes)).toBe(Number(cap) * MB);
  });
});
