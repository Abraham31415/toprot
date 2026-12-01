import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// supabase/migrations/20261204090000_ds_variable_mappings.sql: one test per row level security policy, plus the same-project trigger.
let db: AdminDb;
const h = makeHelpers(() => db);
const insertSql = "insert into public.ds_variable_mappings (study_id, variable_slug, dataset_id, column_name, updated_by) values ($1, $2, $3, 'col', $4) returning id";

beforeAll(async () => { db = await AdminDb.create(); }, 180_000);
afterAll(async () => { await db.close(); });

async function dataset(study: string, user: string) {
  return (await db.pool.query("insert into public.ds_datasets (study_id, name, created_by, source_format) values ($1, 'D', $2, 'csv') returning id", [study, user])).rows[0].id as string;
}
async function setup() {
  const owner = await h.person("Owner", "pro"); const study = await h.project(owner.id);
  const editor = await h.person("Editor"); await h.join(owner.id, study, editor, "editor");
  const reviewer = await h.person("Reviewer"); await h.join(owner.id, study, reviewer, "reviewer");
  const stranger = await h.person("Stranger");
  const ds = await dataset(study, owner.id);
  return { owner, study, editor, reviewer, stranger, ds };
}
const fails = async (p: Promise<unknown>) => { try { await p; return ""; } catch (e) { return (e as Error).message; } };

describe("ds_variable_mappings row level security", () => {
  it("select: project members read, others see nothing", async () => {
    const { owner, study, reviewer, stranger, ds } = await setup();
    await h.asWrite(owner.id, insertSql, [study, "age", ds, owner.id]);
    expect((await h.as(reviewer.id, "select id from public.ds_variable_mappings where study_id = $1", [study])).length).toBe(1);
    expect((await h.as(stranger.id, "select id from public.ds_variable_mappings where study_id = $1", [study])).length).toBe(0);
  });

  it("insert: owners and editors only, and only as themselves", async () => {
    const { owner, study, editor, reviewer, stranger, ds } = await setup();
    expect((await h.asWrite(owner.id, insertSql, [study, "age", ds, owner.id])).length).toBe(1);
    expect((await h.asWrite(editor.id, insertSql, [study, "sex", ds, editor.id])).length).toBe(1);
    expect(await fails(h.asWrite(reviewer.id, insertSql, [study, "bmi", ds, reviewer.id]))).toMatch(/row-level security/);
    expect(await fails(h.asWrite(stranger.id, insertSql, [study, "bmi", ds, stranger.id]))).toMatch(/row-level security/);
    expect(await fails(h.asWrite(editor.id, insertSql, [study, "bmi", ds, owner.id]))).toMatch(/row-level security/);
  });

  it("update: owners and editors only", async () => {
    const { owner, study, editor, reviewer, ds } = await setup();
    await h.asWrite(owner.id, insertSql, [study, "age", ds, owner.id]);
    const upd = "update public.ds_variable_mappings set column_name = 'age_y', updated_by = $2 where study_id = $1 returning id";
    expect((await h.asWrite(editor.id, upd, [study, editor.id])).length).toBe(1);
    expect((await h.asWrite(reviewer.id, upd, [study, reviewer.id])).length).toBe(0);
    expect(await fails(h.asWrite(editor.id, upd, [study, owner.id]))).toMatch(/row-level security/);
  });

  it("delete: owners and editors only", async () => {
    const { owner, study, reviewer, ds } = await setup();
    await h.asWrite(owner.id, insertSql, [study, "age", ds, owner.id]);
    const del = "delete from public.ds_variable_mappings where study_id = $1 returning id";
    expect((await h.asWrite(reviewer.id, del, [study])).length).toBe(0);
    expect((await h.asWrite(owner.id, del, [study])).length).toBe(1);
  });

  it("refuses a dataset from another project, bad slugs, duplicate links and anonymous access", async () => {
    const { owner, study, ds } = await setup();
    const other = await h.project(owner.id);
    const otherDs = await dataset(other, owner.id);
    expect(await fails(h.asWrite(owner.id, insertSql, [study, "age", otherDs, owner.id]))).toMatch(/mapping_dataset_not_in_project/);
    expect(await fails(h.asWrite(owner.id, insertSql, [study, "Age; drop", ds, owner.id]))).toMatch(/check constraint/);
    await h.asWrite(owner.id, insertSql, [study, "age", ds, owner.id]);
    expect(await fails(h.asWrite(owner.id, insertSql, [study, "age", ds, owner.id]))).toMatch(/duplicate key/);
    expect(await fails(h.asWrite(owner.id, "update public.ds_variable_mappings set dataset_id = $2 where study_id = $1 returning id", [study, otherDs]))).toMatch(/mapping_dataset_not_in_project/);
    expect(await fails(db.asRole("anon", owner.id, "select id from public.ds_variable_mappings"))).toMatch(/permission denied/);
  });
});
