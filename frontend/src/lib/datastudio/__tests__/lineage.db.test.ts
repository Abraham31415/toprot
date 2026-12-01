import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// supabase/migrations/20261205090000_ds_dataset_links.sql: one test per row level security policy, the missing update grant, and the guard.
let db: AdminDb;
const h = makeHelpers(() => db);
const SUM = "a".repeat(64);
const insertSql = "insert into public.ds_dataset_links (study_id, source_version_id, target_version_id, relation, created_by) values ($1, $2, $3, 'derived_from', $4) returning id";

beforeAll(async () => { db = await AdminDb.create(); }, 180_000);
afterAll(async () => { await db.close(); });

async function dataset(study: string, user: string, name: string) {
  return (await db.pool.query("insert into public.ds_datasets (study_id, name, created_by, source_format) values ($1, $2, $3, 'csv') returning id", [study, name, user])).rows[0].id as string;
}
async function version(ds: string, study: string, no = 1) {
  return (await db.pool.query(
    `insert into public.ds_versions (dataset_id, study_id, version_no, storage_path, checksum, n_rows, n_cols, bytes, variables, engine_version)
     values ($1, $2, $3, 'p', $4, 10, 2, 100, '[]', 'test') returning id`, [ds, study, no, SUM])).rows[0].id as string;
}
async function setup() {
  const owner = await h.person("Owner", "pro"); const study = await h.project(owner.id);
  const editor = await h.person("Editor"); await h.join(owner.id, study, editor, "editor");
  const reviewer = await h.person("Reviewer"); await h.join(owner.id, study, reviewer, "reviewer");
  const stranger = await h.person("Stranger");
  const a = await dataset(study, owner.id, "A"), b = await dataset(study, owner.id, "B");
  const a1 = await version(a, study), a2 = await version(a, study, 2), b1 = await version(b, study);
  return { owner, study, editor, reviewer, stranger, a1, a2, b1 };
}
const fails = async (p: Promise<unknown>) => { try { await p; return ""; } catch (e) { return (e as Error).message; } };

describe("ds_dataset_links row level security", () => {
  it("select: project members read, others see nothing", async () => {
    const { owner, study, reviewer, stranger, a1, b1 } = await setup();
    await h.asWrite(owner.id, insertSql, [study, a1, b1, owner.id]);
    expect((await h.as(reviewer.id, "select id from public.ds_dataset_links where study_id = $1", [study])).length).toBe(1);
    expect((await h.as(stranger.id, "select id from public.ds_dataset_links where study_id = $1", [study])).length).toBe(0);
  });

  it("insert: owners and editors only, and only as themselves", async () => {
    const { owner, study, editor, reviewer, stranger, a1, a2, b1 } = await setup();
    expect((await h.asWrite(owner.id, insertSql, [study, a1, b1, owner.id])).length).toBe(1);
    expect((await h.asWrite(editor.id, insertSql, [study, b1, a2, editor.id])).length).toBe(1);
    expect(await fails(h.asWrite(reviewer.id, insertSql, [study, a2, b1, reviewer.id]))).toMatch(/row-level security/);
    expect(await fails(h.asWrite(stranger.id, insertSql, [study, a2, b1, stranger.id]))).toMatch(/row-level security/);
    expect(await fails(h.asWrite(editor.id, insertSql, [study, a2, b1, owner.id]))).toMatch(/row-level security/);
  });

  it("update: nobody, links are a record", async () => {
    const { owner, study, a1, b1 } = await setup();
    await h.asWrite(owner.id, insertSql, [study, a1, b1, owner.id]);
    expect(await fails(h.asWrite(owner.id, "update public.ds_dataset_links set note = 'x' where study_id = $1 returning id", [study]))).toMatch(/permission denied/);
  });

  it("delete: owners and editors only", async () => {
    const { owner, study, editor, reviewer, a1, b1 } = await setup();
    await h.asWrite(owner.id, insertSql, [study, a1, b1, owner.id]);
    const del = "delete from public.ds_dataset_links where study_id = $1 returning id";
    expect((await h.asWrite(reviewer.id, del, [study])).length).toBe(0);
    expect((await h.asWrite(editor.id, del, [study])).length).toBe(1);
  });

  it("refuses versions of the same dataset, versions from another project, duplicates, unknown relations and anonymous access", async () => {
    const { owner, study, a1, a2, b1 } = await setup();
    expect(await fails(h.asWrite(owner.id, insertSql, [study, a1, a2, owner.id]))).toMatch(/link_same_dataset/);
    const other = await h.project(owner.id);
    const c1 = await version(await dataset(other, owner.id, "C"), other);
    expect(await fails(h.asWrite(owner.id, insertSql, [study, c1, b1, owner.id]))).toMatch(/link_version_not_in_project/);
    await h.asWrite(owner.id, insertSql, [study, a1, b1, owner.id]);
    expect(await fails(h.asWrite(owner.id, insertSql, [study, a1, b1, owner.id]))).toMatch(/duplicate key/);
    expect(await fails(db.pool.query("insert into public.ds_dataset_links (study_id, source_version_id, target_version_id, relation) values ($1, $2, $3, 'copied')", [study, a2, b1]))).toMatch(/check constraint/);
    expect(await fails(db.asRole("anon", owner.id, "select id from public.ds_dataset_links"))).toMatch(/permission denied/);
  });
});
