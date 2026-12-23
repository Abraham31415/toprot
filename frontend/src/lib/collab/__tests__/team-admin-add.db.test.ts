/* eslint-disable @typescript-eslint/no-explicit-any -- rows from the scratch database are untyped */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers, type Person } from "./helpers";

// 20270225090000_team_admin_add_members.sql: the team's owner and administrators may add team members to a team project.
let db: AdminDb;
const { person, project } = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 120_000);
afterAll(async () => { await db.close(); });

async function setup() {
  const lead = await person("Lead", "pro"), admin = await person("Admin"), owner = await person("Owner"), member = await person("Member"), guest = await person("Guest"), plain = await person("Plain");
  const team = await db.rpc<string>("team_create", { p_actor: lead.id, p_name: "Lab" });
  await db.pool.query(
    "insert into public.team_subscriptions (team_id, status, paid_seats, current_period_start, current_period_end) values ($1, 'active', 10, now() - interval '1 day', now() + interval '20 days')", [team]);
  const add = (p: Person, role: string) => db.pool.query("insert into public.team_memberships (team_id, user_id, role, seat_type) values ($1, $2, $3, $4)", [team, p.id, role, role === "guest" ? "guest" : "paid"]);
  await add(admin, "administrator"); await add(owner, "member"); await add(member, "member"); await add(guest, "guest"); await add(plain, "member");
  const study = await project(owner.id);
  await db.rpc("team_project_move", { p_actor: owner.id, p_study: study, p_team: team });
  return { lead, admin, owner, member, guest, plain, team, study };
}
const addTo = (actor: string, study: string, user: string, role: string) => db.rpc("team_project_add_member", { p_actor: actor, p_study: study, p_user: user, p_role: role });
const roleOn = async (study: string, user: string) => (await db.pool.query("select role from public.project_memberships where study_id = $1 and user_id = $2", [study, user])).rows[0]?.role ?? null;

describe("team owners and administrators adding people to team projects", () => {
  it("lets the team owner and an administrator add members, and tells the project owner", async () => {
    const t = await setup();
    await addTo(t.admin.id, t.study, t.member.id, "editor");
    await addTo(t.lead.id, t.study, t.guest.id, "reviewer");
    expect(await roleOn(t.study, t.member.id)).toBe("editor");
    expect(await roleOn(t.study, t.guest.id)).toBe("reviewer");
    const notes = (await db.pool.query("select title from public.notifications where user_id = $1 order by created_at", [t.owner.id])).rows.map((r: any) => r.title);
    expect(notes.some((n: string) => n.includes("added"))).toBe(true);
  });

  it("keeps the seat rules and does not let them add themselves or change a role", async () => {
    const t = await setup();
    await expect(addTo(t.admin.id, t.study, t.guest.id, "editor")).rejects.toThrow(/guest_reviewer_only/);
    await expect(addTo(t.admin.id, t.study, t.admin.id, "editor")).rejects.toThrow(/cannot_add_self/);
    await expect(addTo(t.admin.id, t.study, t.owner.id, "editor")).rejects.toThrow(/already_on_project/);
    await addTo(t.owner.id, t.study, t.member.id, "viewer");
    await expect(addTo(t.admin.id, t.study, t.member.id, "editor")).rejects.toThrow(/already_on_project/);
    expect(await roleOn(t.study, t.member.id)).toBe("viewer");
    await addTo(t.owner.id, t.study, t.member.id, "editor"); // the project owner can still change roles
    expect(await roleOn(t.study, t.member.id)).toBe("editor");
  });

  it("still refuses ordinary members", async () => {
    const t = await setup();
    await expect(addTo(t.plain.id, t.study, t.member.id, "editor")).rejects.toThrow(/not_owner/);
  });
});
