import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// supabase/migrations/20270302090000_review_extraction.sql: one test per row level security policy, and the checks.
let db: AdminDb;
const h = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 180_000);
afterAll(async () => { await db.close(); });

async function setup() {
  const owner = await h.person("Owner", "pro"); const study = await h.project(owner.id);
  const editor = await h.person("Editor"); await h.join(owner.id, study, editor, "editor");
  const reviewer = await h.person("Reviewer"); await h.join(owner.id, study, reviewer, "reviewer");
  const stranger = await h.person("Stranger");
  const ref = async (s = study) => (await db.pool.query("insert into public.study_references (study_id, identifier_type, title) values ($1, 'manual', 'A paper') returning id", [s])).rows[0].id as string;
  return { owner, study, editor, reviewer, stranger, ref };
}
const fails = async (p: Promise<unknown>) => { try { await p; return ""; } catch (e) { return (e as Error).message; } };

describe("review_extraction_forms", () => {
  const ins = "insert into public.review_extraction_forms (study_id, fields, updated_by) values ($1, $2, $3) returning study_id";
  it("owners and editors save the form as themselves; members read; others cannot", async () => {
    const { owner, study, editor, reviewer, stranger } = await setup();
    expect(await fails(h.asWrite(reviewer.id, ins, [study, "[]", reviewer.id]))).toMatch(/row-level security/);
    expect(await fails(h.asWrite(editor.id, ins, [study, "[]", owner.id]))).toMatch(/row-level security/);
    expect((await h.asWrite(editor.id, ins, [study, '[{"key":"n","label":"N","type":"integer"}]', editor.id])).length).toBe(1);
    expect((await h.as(reviewer.id, "select study_id from public.review_extraction_forms where study_id = $1", [study])).length).toBe(1);
    expect((await h.as(stranger.id, "select study_id from public.review_extraction_forms where study_id = $1", [study])).length).toBe(0);
    const upd = "update public.review_extraction_forms set fields = '[]', updated_by = $2 where study_id = $1 returning study_id";
    expect((await h.asWrite(reviewer.id, upd, [study, reviewer.id])).length).toBe(0);
    expect((await h.asWrite(owner.id, upd, [study, owner.id])).length).toBe(1);
  });
  it("needs a list of fields", async () => {
    const { owner, study } = await setup();
    expect(await fails(db.pool.query(ins, [study, '{"a":1}', owner.id]))).toMatch(/check constraint/);
  });
});

describe("review_extraction_records", () => {
  const ins = "insert into public.review_extraction_records (study_id, reference_id, values, extracted_by, updated_by) values ($1, $2, $3, $4, $4) returning id";
  it("owners and editors extract; members read; a check needs who and when", async () => {
    const { owner, study, editor, reviewer, stranger, ref } = await setup();
    const r = await ref();
    expect(await fails(h.asWrite(reviewer.id, ins, [study, r, '{"n":3}', reviewer.id]))).toMatch(/row-level security/);
    expect((await h.asWrite(owner.id, ins, [study, r, '{"n":3}', owner.id])).length).toBe(1);
    expect((await h.as(reviewer.id, "select id from public.review_extraction_records where study_id = $1", [study])).length).toBe(1);
    expect((await h.as(stranger.id, "select id from public.review_extraction_records where study_id = $1", [study])).length).toBe(0);
    const check = "update public.review_extraction_records set checked_by = $2, checked_at = now(), updated_by = $2 where study_id = $1 returning id";
    expect((await h.asWrite(editor.id, check, [study, editor.id])).length).toBe(1);
    expect(await fails(db.pool.query("update public.review_extraction_records set checked_at = null where study_id = $1", [study]))).toMatch(/review_extraction_records_checked/);
    expect((await h.asWrite(reviewer.id, "delete from public.review_extraction_records where study_id = $1 returning id", [study])).length).toBe(0);
    expect((await h.asWrite(editor.id, "delete from public.review_extraction_records where study_id = $1 returning id", [study])).length).toBe(1);
  });
  it("has one row per study, from the same project, and goes with its reference", async () => {
    const { owner, study, ref } = await setup();
    const r = await ref();
    await db.pool.query(ins, [study, r, "{}", owner.id]);
    expect(await fails(db.pool.query(ins, [study, r, "{}", owner.id]))).toMatch(/duplicate key/);
    expect(await fails(db.pool.query(ins, [study, await ref(), "[]", owner.id]))).toMatch(/check constraint/);
    const other = await h.project((await h.person("O")).id, "Other");
    expect(await fails(db.pool.query(ins, [study, await ref(other), "{}", owner.id]))).toMatch(/foreign key/);
    await db.pool.query("delete from public.study_references where id = $1", [r]);
    expect((await db.pool.query("select id from public.review_extraction_records where reference_id = $1", [r])).rows.length).toBe(0);
  });
  it("lets Data Studio take extraction as a dataset source", async () => {
    const { owner, study } = await setup();
    await db.pool.query("insert into public.ds_datasets (study_id, name, source_format, created_by) values ($1, 'Review extraction', 'extraction', $2)", [study, owner.id]);
  });
});
