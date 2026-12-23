/* eslint-disable @typescript-eslint/no-explicit-any -- rows from the scratch database are untyped */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers, type Person } from "./helpers";

// 20270223090000_team_project_move.sql: an owner may move a personal project into a team they hold a paid seat on; nothing else moves it.
let db: AdminDb;
const { person, project, join, asWrite } = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 120_000);
afterAll(async () => { await db.close(); });

async function activeTeam(owner: Person, seats = 5) {
  const team = await db.rpc<string>("team_create", { p_actor: owner.id, p_name: "Lab" });
  await db.pool.query(
    "insert into public.team_subscriptions (team_id, status, paid_seats, current_period_start, current_period_end) values ($1, 'active', $2, now() - interval '1 day', now() + interval '20 days')",
    [team, seats]);
  return team;
}
async function addToTeam(team: string, who: Person, role = "member") {
  await db.pool.query("insert into public.team_memberships (team_id, user_id, role, seat_type) values ($1, $2, $3, $4)", [team, who.id, role, role === "guest" ? "guest" : "paid"]);
}
const move = (actor: string, study: string, team: string) => db.rpc("team_project_move", { p_actor: actor, p_study: study, p_team: team });
const teamOf = async (study: string) => (await db.pool.query("select team_id from public.studies where id = $1", [study])).rows[0].team_id;

describe("moving a personal project into a team", () => {
  it("lets the owner move it, keeps its people, and offers only active teams", async () => {
    const owner = await person("Owner", "pro"), reviewer = await person("Reviewer");
    const team = await activeTeam(owner);
    const study = await project(owner.id);
    await join(owner.id, study, reviewer, "reviewer");
    expect(await db.rpc("team_move_targets", { p_actor: owner.id })).toEqual([{ id: team, name: "Lab" }]);
    expect(await move(owner.id, study, team)).toMatchObject({ study_id: study, team_id: team });
    expect(await teamOf(study)).toBe(team);
    expect((await db.pool.query("select role from public.project_memberships where study_id = $1", [study])).rows.map((r: any) => r.role)).toEqual(["reviewer"]);
    expect(await db.pool.query("select public.collab_project_plan($1) as p", [study]).then((r) => r.rows[0].p)).toBe("team");
    await expect(move(owner.id, study, team)).rejects.toThrow(/already_team_project/);
  });

  it("refuses someone else, a team without a paid seat or plan, and editors who are not on the team", async () => {
    const owner = await person("Owner", "pro"), other = await person("Other"), editor = await person("Editor");
    const team = await activeTeam(owner);
    const study = await project(owner.id);
    await expect(move(other.id, study, team)).rejects.toThrow(/not_owner/);
    const otherOwner = await person("Lead");
    const theirTeam = await activeTeam(otherOwner);
    await expect(move(owner.id, study, theirTeam)).rejects.toThrow(/not_team_member/);
    await join(owner.id, study, editor, "editor");
    await expect(move(owner.id, study, team)).rejects.toThrow(/members_need_seats/);
    await addToTeam(team, editor);
    await move(owner.id, study, team);
    expect(await teamOf(study)).toBe(team);

    const lapsedOwner = await person("Lapsed");
    const lapsed = await db.rpc<string>("team_create", { p_actor: lapsedOwner.id, p_name: "Unpaid" });
    const s2 = await project(lapsedOwner.id);
    await expect(move(lapsedOwner.id, s2, lapsed)).rejects.toThrow(/team_plan_inactive/);
    expect(await db.rpc("team_move_targets", { p_actor: lapsedOwner.id })).toEqual([]);
  });

  it("still stops the browser from changing a project's team directly", async () => {
    const owner = await person("Owner", "pro");
    const team = await activeTeam(owner);
    const study = await project(owner.id);
    await expect(asWrite(owner.id, "update public.studies set team_id = $1 where id = $2", [team, study])).rejects.toThrow(/team_id_immutable/);
  });

  it("checks the team's project limit", async () => {
    const owner = await person("Owner", "pro");
    const team = await activeTeam(owner);
    await db.pool.query("update public.team_limits set value = 0 where plan_key = 'team' and limit_key = 'max_projects'");
    try {
      const study = await project(owner.id);
      await expect(move(owner.id, study, team)).rejects.toThrow(/team_project_limit/);
    } finally {
      await db.pool.query("update public.team_limits set value = 200 where plan_key = 'team' and limit_key = 'max_projects'");
    }
  });

  it("runs again safely", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270223090000_team_project_move.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
  });
});
