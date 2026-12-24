/* eslint-disable @typescript-eslint/no-explicit-any -- rows from the scratch database are untyped */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";

// Inviting to a project by ORCID iD (20270308090000): reaches only an account that linked the iD, and hides its email from the owner.
let db: AdminDb;
const ID = "0000-0002-1825-0097";

async function person(name: string, orcid: string | null = null) {
  const email = `${name.toLowerCase()}-${Math.random().toString(36).slice(2, 7)}@test.local`;
  const id = await db.user(email);
  await db.pool.query("insert into public.profiles (id, role, full_name) values ($1, 'student', $2) on conflict (id) do update set full_name = excluded.full_name", [id, name]);
  // Linking runs as the server (as after ORCID's sign-in), which the profile trigger allows.
  if (orcid) await db.pool.query("update public.profiles set orcid_id = $2, orcid_verified_at = now() where id = $1", [id, orcid]);
  return { id, email };
}
const project = async (owner: string) => (await db.pool.query("insert into public.studies (owner_id, title) values ($1, 'Study') returning id", [owner])).rows[0].id as string;
const byOrcid = (actor: string, study: string, orcid: string, role = "reviewer") => db.rpc<any>("collab_invite_orcid", { p_actor: actor, p_study: study, p_orcid: orcid, p_role: role, p_label: null });
const as = <T = any>(user: string, sql: string, params: unknown[] = []) => db.asRole<T>("authenticated", user, sql, params);

beforeAll(async () => { db = await AdminDb.create(); }, 120_000);
afterAll(async () => { await db.close(); });

describe("inviting by ORCID iD", () => {
  it("invites the account that linked the iD, and it accepts in the usual way", async () => {
    const o = await person("Owner"); const s = await project(o.id); const m = await person("Member", ID);
    const inv = await byOrcid(o.id, s, ID.toLowerCase());
    expect(inv.email).toBe(m.email); // for the server to send the email
    expect(inv.orcid).toBe(ID);
    const ok = await db.rpc("collab_accept", { p_actor: m.id, p_token: inv.token });
    expect(ok.role).toBe("reviewer");
  });

  it("never shows the invitee's email to the owner", async () => {
    const o = await person("Owner"); const s = await project(o.id); const m = await person("Member", "0000-0001-5109-3700");
    await byOrcid(o.id, s, "0000-0001-5109-3700");
    await db.rpc("collab_invite", { p_actor: o.id, p_study: s, p_email: "typed@test.local", p_role: "reviewer", p_label: null });
    const view = await db.rpc<any>("collab_project_people", { p_actor: o.id, p_study: s });
    expect(JSON.stringify(view)).not.toContain(m.email);
    const viaOrcid = view.invitations.find((i: any) => i.invited_orcid);
    expect(viaOrcid).toMatchObject({ email: null, invited_orcid: "0000-0001-5109-3700" });
    expect(view.invitations.find((i: any) => !i.invited_orcid).email).toBe("typed@test.local");
    // Read directly under row level security: the raw column is closed, email_shown is empty for the iD invitation.
    await expect(as(o.id, "select email from public.project_invitations where study_id = $1", [s])).rejects.toThrow(/permission denied/);
    const rows = await as(o.id, "select email_shown, invited_orcid from public.project_invitations where study_id = $1 order by created_at", [s]);
    expect(rows).toEqual([{ email_shown: null, invited_orcid: "0000-0001-5109-3700" }, { email_shown: "typed@test.local", invited_orcid: null }]);
  });

  it("refuses an iD nobody linked, a bad iD, yourself, a member and a stranger's project", async () => {
    const o = await person("Owner", "0000-0003-1419-2405"); const s = await project(o.id); const x = await person("Stranger");
    await db.rpcFails("collab_invite_orcid", { p_actor: o.id, p_study: s, p_orcid: "0000-0002-9079-593X", p_role: "reviewer", p_label: null }, "orcid_unknown");
    await db.rpcFails("collab_invite_orcid", { p_actor: o.id, p_study: s, p_orcid: "not an id", p_role: "reviewer", p_label: null }, "invalid_orcid");
    await db.rpcFails("collab_invite_orcid", { p_actor: o.id, p_study: s, p_orcid: "0000-0003-1419-2405", p_role: "reviewer", p_label: null }, "cannot_invite_self");
    const m = await person("Member", "0000-0002-1694-233X");
    const inv = await byOrcid(o.id, s, "0000-0002-1694-233X");
    await db.rpcFails("collab_invite_orcid", { p_actor: o.id, p_study: s, p_orcid: "0000-0002-1694-233X", p_role: "reviewer", p_label: null }, "already_invited");
    await db.rpc("collab_accept", { p_actor: m.id, p_token: inv.token });
    await db.rpcFails("collab_invite_orcid", { p_actor: o.id, p_study: s, p_orcid: "0000-0002-1694-233X", p_role: "reviewer", p_label: null }, "already_member");
    await db.rpcFails("collab_invite_orcid", { p_actor: x.id, p_study: s, p_orcid: "0000-0002-1694-233X", p_role: "reviewer", p_label: null }, "not_owner");
    await expect(as(x.id, "select public.collab_invite_orcid($1, $2, $3, 'reviewer', null)", [x.id, s, ID])).rejects.toThrow(/permission denied/);
  });
});
