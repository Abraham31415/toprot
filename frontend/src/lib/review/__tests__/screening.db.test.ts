import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// supabase/migrations/20261217090000_search_log_and_screening.sql: one test per row level security policy, and the checks.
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

describe("study_searches", () => {
  const ins = "insert into public.study_searches (study_id, source, query, results_count, created_by) values ($1, 'PubMed', 'cataract', 10, $2) returning id";
  it("members read; owners and editors add as themselves, change and delete; others cannot", async () => {
    const { owner, study, editor, reviewer, stranger } = await setup();
    expect((await h.asWrite(owner.id, ins, [study, owner.id])).length).toBe(1);
    expect((await h.asWrite(editor.id, ins, [study, editor.id])).length).toBe(1);
    expect(await fails(h.asWrite(reviewer.id, ins, [study, reviewer.id]))).toMatch(/row-level security/);
    expect(await fails(h.asWrite(editor.id, ins, [study, owner.id]))).toMatch(/row-level security/);
    expect((await h.as(reviewer.id, "select id from public.study_searches where study_id = $1", [study])).length).toBe(2);
    expect((await h.as(stranger.id, "select id from public.study_searches where study_id = $1", [study])).length).toBe(0);
    const upd = "update public.study_searches set records_identified = 5 where study_id = $1 returning id";
    expect((await h.asWrite(reviewer.id, upd, [study])).length).toBe(0);
    expect((await h.asWrite(editor.id, upd, [study])).length).toBe(2);
    const del = "delete from public.study_searches where study_id = $1 returning id";
    expect((await h.asWrite(reviewer.id, del, [study])).length).toBe(0);
    expect((await h.asWrite(owner.id, del, [study])).length).toBe(2);
    expect(await fails(db.asRole("anon", owner.id, "select id from public.study_searches"))).toMatch(/permission denied/);
  });
  it("refuses an empty query, an unknown kind and negative counts", async () => {
    const { owner, study } = await setup();
    expect(await fails(db.pool.query("insert into public.study_searches (study_id, source, query) values ($1, 'PubMed', '  ')", [study]))).toMatch(/check constraint/);
    expect(await fails(db.pool.query("insert into public.study_searches (study_id, source, query, kind) values ($1, 'PubMed', 'x', 'blog')", [study]))).toMatch(/check constraint/);
    expect(await fails(db.pool.query("insert into public.study_searches (study_id, source, query, results_count, created_by) values ($1, 'PubMed', 'x', -1, $2)", [study, owner.id]))).toMatch(/check constraint/);
  });
});

describe("reference_screening", () => {
  const ins = "insert into public.reference_screening (study_id, reference_id, title_abstract, updated_by) values ($1, $2, 'include', $3) returning id";
  it("members read; owners and editors decide as themselves; others cannot", async () => {
    const { owner, study, editor, reviewer, stranger, ref } = await setup();
    expect((await h.asWrite(owner.id, ins, [study, await ref(), owner.id])).length).toBe(1);
    expect((await h.asWrite(editor.id, ins, [study, await ref(), editor.id])).length).toBe(1);
    expect(await fails(h.asWrite(reviewer.id, ins, [study, await ref(), reviewer.id]))).toMatch(/row-level security/);
    expect(await fails(h.asWrite(editor.id, ins, [study, await ref(), owner.id]))).toMatch(/row-level security/);
    expect((await h.as(reviewer.id, "select id from public.reference_screening where study_id = $1", [study])).length).toBe(2);
    expect((await h.as(stranger.id, "select id from public.reference_screening where study_id = $1", [study])).length).toBe(0);
    const upd = "update public.reference_screening set title_abstract = 'exclude', updated_by = $2 where study_id = $1 returning id";
    expect((await h.asWrite(reviewer.id, upd, [study, reviewer.id])).length).toBe(0);
    expect((await h.asWrite(editor.id, upd, [study, editor.id])).length).toBe(2);
    const del = "delete from public.reference_screening where study_id = $1 returning id";
    expect((await h.asWrite(reviewer.id, del, [study])).length).toBe(0);
    expect((await h.asWrite(owner.id, del, [study])).length).toBe(2);
  });
  it("needs inclusion at title and abstract before full text, and a reason for a full-text exclusion", async () => {
    const { study, ref } = await setup();
    const q = "insert into public.reference_screening (study_id, reference_id, title_abstract, full_text, exclusion_reason) values ($1, $2, $3, $4, $5)";
    expect(await fails(db.pool.query(q, [study, await ref(), "exclude", "include", ""]))).toMatch(/stage_order/);
    expect(await fails(db.pool.query(q, [study, await ref(), "include", "exclude", " "]))).toMatch(/reference_screening_reason/);
    await db.pool.query(q, [study, await ref(), "include", "exclude", "Wrong population"]);
    const other = await h.project((await h.person("O")).id, "Other");
    expect(await fails(db.pool.query(q, [study, await ref(other), "include", null, ""]))).toMatch(/foreign key/);
  });
});

describe("study_review_settings", () => {
  it("members read; owners and editors save; the review set must be a collection of the same project", async () => {
    const { owner, study, editor, reviewer } = await setup();
    const coll = (await db.pool.query("insert into public.reference_collections (study_id, name) values ($1, 'Search results') returning id", [study])).rows[0].id;
    const ins = "insert into public.study_review_settings (study_id, collection_id, duplicates_removed, updated_by) values ($1, $2, 3, $3) returning study_id";
    expect(await fails(h.asWrite(reviewer.id, ins, [study, coll, reviewer.id]))).toMatch(/row-level security/);
    expect((await h.asWrite(editor.id, ins, [study, coll, editor.id])).length).toBe(1);
    expect((await h.as(reviewer.id, "select duplicates_removed from public.study_review_settings where study_id = $1", [study]))[0].duplicates_removed).toBe(3);
    const other = await h.project(owner.id, "Other");
    const foreign = (await db.pool.query("insert into public.reference_collections (study_id, name) values ($1, 'X') returning id", [other])).rows[0].id;
    expect(await fails(h.asWrite(owner.id, "update public.study_review_settings set collection_id = $2, updated_by = $3 where study_id = $1", [study, foreign, owner.id]))).toMatch(/collection_not_in_project/);
    expect((await h.asWrite(reviewer.id, "update public.study_review_settings set duplicates_removed = 9, updated_by = $2 where study_id = $1 returning study_id", [study, reviewer.id])).length).toBe(0);
  });
});
