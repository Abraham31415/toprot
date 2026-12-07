/* eslint-disable @typescript-eslint/no-explicit-any -- rows from the scratch database are untyped */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// 20261216090000_approval_integrity.sql: a browser session can record only ITSELF as an approver, and only as a reviewer (supervisor) on
// the project. Each statement below is what a signed-in person could send straight to the database API, without the app.
let db: AdminDb;
const { person, project, join, as } = makeHelpers(() => db);

beforeAll(async () => { db = await AdminDb.create(); }, 120_000);
afterAll(async () => { await db.close(); });

const versionOf = async (study: string) =>
  (await db.pool.query("select id from public.protocol_versions where study_id = $1 and status = 'draft'", [study])).rows[0].id as string;

async function setup(withSupervisor = true) {
  const owner = await person("Owner"); const sup = await person("Sup", "free", "supervisor");
  const study = await project(owner.id, "Thesis");
  if (withSupervisor) await join(owner.id, study, sup, "reviewer");
  const version = await versionOf(study);
  return { owner, sup, study, version };
}

/** A registered version 1 and a draft version 2, as the app leaves them after "Amend". Written by the server, which the guard ignores. */
async function amendable(study: string, version: string) {
  await db.pool.query("update public.protocol_versions set status = 'registered', registration_method = 'self', registered_at = now() where id = $1", [version]);
  const v2 = (await db.pool.query("insert into public.protocol_versions (study_id, version_number, status) values ($1, 2, 'draft') returning id", [study])).rows[0].id as string;
  return { v1: version, v2 };
}

const REGISTER_AS_SUPERVISOR = `update public.protocol_versions set status = 'registered', registered_at = now(), registration_method = 'supervisor_approved',
  registered_by = $2, approved_by = $2 where id = $1 returning status, approved_by`;

describe("protocol versions", () => {
  it("refuses an owner who records a supervisor as having approved their protocol", async () => {
    const { owner, sup, version } = await setup();
    await expect(as(owner.id, REGISTER_AS_SUPERVISOR, [version, sup.id])).rejects.toThrow(/Only a supervisor/);
    await expect(as(owner.id, "update public.protocol_versions set approved_by = $2 where id = $1", [version, sup.id])).rejects.toThrow(/Only a supervisor/);
    await expect(as(owner.id, `update public.protocol_versions set status = 'registered', registered_at = now(), registration_method = 'supervisor_approved',
      registered_by = $2 where id = $1`, [version, owner.id])).rejects.toThrow(/Only a supervisor/);
  });

  it("refuses registering in someone else's name, or naming an approver on a self-lock", async () => {
    const { owner, sup, version } = await setup();
    await expect(as(owner.id, `update public.protocol_versions set status = 'registered', registered_at = now(), registration_method = 'self', registered_by = $2
      where id = $1`, [version, sup.id])).rejects.toThrow(/your own name/);
    await expect(as(owner.id, `update public.protocol_versions set status = 'registered', registered_at = now(), registered_by = $2 where id = $1`,
      [version, owner.id])).rejects.toThrow(/your own name/);
  });

  it("still lets the owner lock without approval, as the app does", async () => {
    const { owner, version } = await setup();
    const rows = await as(owner.id, `update public.protocol_versions set status = 'registered', registered_at = now(), registration_method = 'self',
      registered_by = $2 where id = $1 returning status, approved_by`, [version, owner.id]);
    expect(rows).toEqual([{ status: "registered", approved_by: null }]);
  });

  it("lets the supervisor approve and lock in their own name, and only in their own name", async () => {
    const { owner, sup, version } = await setup();
    await db.pool.query("update public.protocol_versions set approval_requested_at = now() where id = $1", [version]);
    expect(await as(sup.id, REGISTER_AS_SUPERVISOR, [version, sup.id])).toEqual([{ status: "registered", approved_by: sup.id }]);
    await expect(as(sup.id, REGISTER_AS_SUPERVISOR, [version, owner.id])).rejects.toThrow(/Only a supervisor/);
  });

  it("does not let the owner, who is not a reviewer, approve even in their own name", async () => {
    const { owner, version } = await setup();
    await expect(as(owner.id, REGISTER_AS_SUPERVISOR, [version, owner.id])).rejects.toThrow(/Only a supervisor/);
  });

  it("starts every new version as an unregistered draft", async () => {
    const { owner, sup, study, version } = await setup();
    await db.pool.query("update public.protocol_versions set status = 'registered', registration_method = 'self', registered_at = now() where id = $1", [version]);
    await expect(as(owner.id, `insert into public.protocol_versions (study_id, version_number, status, registration_method, registered_at, registered_by, approved_by)
      values ($1, 2, 'registered', 'supervisor_approved', now(), $2, $3)`, [study, owner.id, sup.id])).rejects.toThrow(/unregistered draft/);
    await expect(as(owner.id, "insert into public.protocol_versions (study_id, version_number, status, approved_by) values ($1, 2, 'draft', $2)", [study, sup.id]))
      .rejects.toThrow(/unregistered draft/);
    expect(await as(owner.id, "insert into public.protocol_versions (study_id, version_number, status) values ($1, 2, 'draft') returning status", [study]))
      .toEqual([{ status: "draft" }]);
  });

  it("still lets the owner supersede a registered version and edit a draft", async () => {
    const { owner, study, version } = await setup();
    const { v1, v2 } = await amendable(study, version);
    expect(await as(owner.id, "update public.protocol_versions set status = 'superseded' where id = $1 returning status", [v1])).toEqual([{ status: "superseded" }]);
    expect(await as(owner.id, "update public.protocol_versions set study_title = 'New title' where id = $1 returning study_title", [v2])).toEqual([{ study_title: "New title" }]);
  });
});

describe("amendments", () => {
  const propose = (actor: string, a: { study: string; v1: string; v2: string }, status: string, proposedBy = actor, reviewedBy: string | null = null) =>
    as(actor, `insert into public.amendments (study_id, previous_version_id, new_version_id, reason, status, proposed_by, reviewed_by, reviewed_at)
      values ($1, $2, $3, 'Changed the sample size', $4, $5, $6, case when $6::uuid is null then null else now() end) returning status`, [a.study, a.v1, a.v2, status, proposedBy, reviewedBy]);

  async function proposed() {
    const s = await setup();
    const { v1, v2 } = await amendable(s.study, s.version);
    const id = (await db.pool.query(`insert into public.amendments (study_id, previous_version_id, new_version_id, reason, status, proposed_by)
      values ($1, $2, $3, 'Changed the sample size', 'proposed', $4) returning id`, [s.study, v1, v2, s.owner.id])).rows[0].id as string;
    return { ...s, v1, v2, id };
  }

  it("lets the owner propose an amendment, only in their own name, and never as already approved", async () => {
    const { owner, sup, study, version } = await setup();
    const a = { study, ...(await amendable(study, version)) };
    expect(await propose(owner.id, a, "proposed")).toEqual([{ status: "proposed" }]);
    await expect(propose(owner.id, a, "proposed", sup.id)).rejects.toThrow(/your own name/);
    await expect(propose(owner.id, a, "approved", owner.id, sup.id)).rejects.toThrow(/Only a supervisor/);
    await expect(propose(owner.id, a, "proposed", owner.id, sup.id)).rejects.toThrow(/not been reviewed/);
  });

  it("applies an amendment without review only when the project has no supervisor", async () => {
    const supervised = await setup(true);
    await expect(propose(supervised.owner.id, { study: supervised.study, ...(await amendable(supervised.study, supervised.version)) }, "applied", supervised.owner.id, supervised.owner.id))
      .rejects.toThrow(/has a supervisor/);
    const solo = await setup(false);
    const a = { study: solo.study, ...(await amendable(solo.study, solo.version)) };
    expect(await propose(solo.owner.id, a, "applied", solo.owner.id, solo.owner.id)).toEqual([{ status: "applied" }]);
    await expect(propose(solo.owner.id, a, "applied", solo.owner.id, solo.sup.id)).rejects.toThrow(/proposer as the reviewer/);
  });

  it("refuses an owner who approves their own amendment in the supervisor's name", async () => {
    const { owner, sup, id } = await proposed();
    await expect(as(owner.id, "update public.amendments set status = 'approved', reviewed_by = $2, reviewed_at = now() where id = $1", [id, sup.id]))
      .rejects.toThrow(/Only a supervisor/);
    await expect(as(owner.id, "update public.amendments set proposed_by = $2 where id = $1", [id, sup.id])).rejects.toThrow(/cannot be changed/);
  });

  it("lets the supervisor approve or reject in their own name, once", async () => {
    const { owner, sup, id } = await proposed();
    const decide = (actor: string, status: string, reviewer: string) =>
      as(actor, "update public.amendments set status = $2, reviewed_by = $3, reviewed_at = now() where id = $1 returning status, reviewed_by", [id, status, reviewer]);
    expect(await decide(sup.id, "approved", sup.id)).toEqual([{ status: "approved", reviewed_by: sup.id }]);
    expect(await decide(sup.id, "rejected", sup.id)).toEqual([{ status: "rejected", reviewed_by: sup.id }]);
    await expect(decide(sup.id, "approved", owner.id)).rejects.toThrow(/Only a supervisor/);
    await db.pool.query("update public.amendments set status = 'approved', reviewed_by = $2, reviewed_at = now() where id = $1", [id, sup.id]);
    await expect(decide(sup.id, "rejected", sup.id)).rejects.toThrow(/Only a supervisor/);
  });

  it("still lets the owner correct the reason of a proposed amendment", async () => {
    const { owner, id } = await proposed();
    expect(await as(owner.id, "update public.amendments set reason = 'Corrected reason' where id = $1 returning reason", [id])).toEqual([{ reason: "Corrected reason" }]);
  });
});
