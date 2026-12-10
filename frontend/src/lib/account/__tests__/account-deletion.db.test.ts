import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// 20261220090000_account_deletion.sql: deleting an account (a row in auth.users) works for people with a real project history, and the
// guards it loosens still refuse the same edits from a signed-in person.
let db: AdminDb;
const { person, project, join, as } = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 120_000);
afterAll(async () => { await db.close(); });

const HASH = "a".repeat(64);
const remove = (id: string) => db.pool.query("delete from auth.users where id = $1", [id]);

async function history() {
  const owner = await person("Owner", "pro"); const ed = await person("Ed", "pro"); const sup = await person("Sup", "free", "supervisor");
  const study = await project(owner.id); await join(owner.id, study, ed, "editor"); await join(owner.id, study, sup, "reviewer");
  const v = (await db.pool.query("select id from public.protocol_versions where study_id = $1", [study])).rows[0].id;
  await db.pool.query("update public.protocol_versions set updated_by = $2 where id = $1", [v, ed.id]);
  await db.pool.query(`update public.protocol_versions set status = 'registered', registration_method = 'supervisor_approved', registered_at = now(),
    registered_by = $2, approved_by = $3 where id = $1`, [v, owner.id, sup.id]);
  const ds = (await db.pool.query("insert into public.ds_datasets (study_id, name, created_by) values ($1, 'D', $2) returning id", [study, ed.id])).rows[0].id;
  await db.pool.query(`insert into public.ds_versions (dataset_id, study_id, version_no, storage_path, checksum, n_rows, n_cols, bytes, variables, engine_version, created_by)
    values ($1, $2, 1, 'x', $4, 1, 1, 1, '[]', 'e', $3)`, [ds, study, ed.id, HASH]);
  await db.pool.query("insert into public.review_tasks (study_id, title, created_by, assignee_id) values ($1, 'T', $2, $3)", [study, ed.id, owner.id]);
  const sub = (await db.pool.query("insert into public.review_submissions (study_id, submission_number, snapshot, content_hash) values ($1, 1, '{}', $2) returning id", [study, HASH])).rows[0].id;
  await db.pool.query("insert into public.review_approvals (study_id, reviewer_id, submission_id, approval_number, content_hash) values ($1, $2, $3, 1, $4)", [study, sup.id, sub, HASH]);
  // Literature review records, each last touched by the editor; the screening settings have a guard of their own.
  const ref = (await db.pool.query("insert into public.study_references (study_id, identifier_type, title) values ($1, 'manual', 'A trial') returning id", [study])).rows[0].id;
  const col = (await db.pool.query("insert into public.reference_collections (study_id, name) values ($1, 'Review set') returning id", [study])).rows[0].id;
  await db.pool.query("insert into public.study_review_settings (study_id, collection_id, updated_by) values ($1, $2, $3)", [study, col, ed.id]);
  await db.pool.query("insert into public.study_searches (study_id, source, query, created_by) values ($1, 'PubMed', 'x', $2)", [study, ed.id]);
  await db.pool.query("insert into public.reference_screening (study_id, reference_id, title_abstract, updated_by) values ($1, $2, 'include', $3)", [study, ref, ed.id]);
  await db.pool.query("insert into public.study_evidence (study_id, reference_id, updated_by) values ($1, $2, $3)", [study, ref, ed.id]);
  return { owner, ed, sup, study, v };
}

describe("deleting an account", () => {
  it("works for an editor and a supervisor on someone else's locked project, and keeps the project", async () => {
    const { owner, ed, sup, study, v } = await history();
    await remove(ed.id);
    await remove(sup.id);
    const row = (await db.pool.query("select status, updated_by, approved_by, registered_by from public.protocol_versions where id = $1", [v])).rows[0];
    expect(row).toEqual({ status: "registered", updated_by: null, approved_by: null, registered_by: owner.id });
    expect((await db.pool.query("select count(*)::int n from public.studies where id = $1", [study])).rows[0].n).toBe(1);
    expect((await db.pool.query("select created_by from public.review_tasks where study_id = $1", [study])).rows[0].created_by).toBeNull();
  });

  it("works for the owner of a locked project, and removes the project", async () => {
    const { owner, study } = await history();
    await remove(owner.id);
    expect((await db.pool.query("select count(*)::int n from public.studies where id = $1", [study])).rows[0].n).toBe(0);
  });

  it("still refuses the same edits from a signed-in person while the account exists", async () => {
    const { owner, ed, v } = await history();
    await expect(as(owner.id, "update public.protocol_versions set updated_by = null where id = $1", [v])).rejects.toThrow(/immutable/);
    await expect(db.pool.query("update public.ds_versions set created_by = null where created_by = $1", [ed.id])).rejects.toThrow(/ds_version_immutable/);
    await expect(db.pool.query("delete from public.review_approvals")).rejects.toThrow(/approvals_are_immutable/);
  });
});
