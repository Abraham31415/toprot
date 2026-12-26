/* eslint-disable @typescript-eslint/no-explicit-any -- rows from pg are untyped */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// supabase/migrations/20270319090000_review_dual_extraction.sql: outcome lists, each reviewer's own extraction and appraisal beside
// the agreed one, nobody writing another reviewer's copy, and merges keeping every copy.
let db: AdminDb;
const h = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 180_000);
afterAll(async () => { await db.close(); });
const q = async (sql: string, params: unknown[] = []) => (await db.pool.query(sql, params)).rows as any[];

async function setup() {
  const owner = await h.person("Owner", "pro");
  const study = await h.project(owner.id, "Review");
  const editor = await h.person("Editor"); await h.join(owner.id, study, editor, "editor");
  const ref = async (title: string) => (await q("insert into study_references (study_id, identifier_type, title) values ($1, 'manual', $2) returning id", [study, title]))[0].id as string;
  return { owner, editor, study, keep: await ref("Kept"), dup: await ref("Duplicate") };
}
const rec = (user: string, study: string, ref: string, reviewer: string | null, values: object) =>
  h.asWrite(user, "insert into review_extraction_records (study_id, reference_id, values, extracted_by, updated_by, reviewer_id) values ($1, $2, $3, $4, $4, $5)", [study, ref, JSON.stringify(values), user, reviewer]);

describe("two independent extractors", () => {
  it("keeps an agreed record and one copy per reviewer for each study", async () => {
    const s = await setup();
    await rec(s.owner.id, s.study, s.keep, null, { n: 1 });
    await rec(s.owner.id, s.study, s.keep, s.owner.id, { n: 2 });
    await rec(s.editor.id, s.study, s.keep, s.editor.id, { n: 3 });
    await expect(rec(s.owner.id, s.study, s.keep, null, { n: 4 })).rejects.toThrow(/one_per_reviewer|duplicate/);
    await expect(rec(s.owner.id, s.study, s.keep, s.owner.id, { n: 5 })).rejects.toThrow(/one_per_reviewer|duplicate/);
    expect(await q("select count(*)::int as n from review_extraction_records where study_id = $1", [s.study])).toEqual([{ n: 3 }]);
  });
  it("lets nobody write or change another reviewer's copy", async () => {
    const s = await setup();
    await expect(rec(s.editor.id, s.study, s.keep, s.owner.id, { n: 1 })).rejects.toThrow();
    await rec(s.owner.id, s.study, s.keep, s.owner.id, { n: 1 });
    const changed = await h.asWrite(s.editor.id, "update review_extraction_records set values = '{\"n\": 9}', updated_by = $2 where study_id = $1 and reviewer_id = $3 returning id", [s.study, s.editor.id, s.owner.id]);
    expect(changed).toHaveLength(0);
    const rob = (user: string, reviewer: string | null) => h.asWrite(user, "insert into review_rob_assessments (study_id, reference_id, tool, outcome, assessed_by, updated_by, reviewer_id) values ($1, $2, 'rob2', 'VA', $3, $3, $4)", [s.study, s.keep, user, reviewer]);
    await rob(s.owner.id, s.owner.id);
    await rob(s.editor.id, s.editor.id);
    await rob(s.editor.id, null);
    await expect(rob(s.editor.id, s.owner.id)).rejects.toThrow();
  });
  it("stores the form's outcome list and the review's setting", async () => {
    const s = await setup();
    await h.asWrite(s.owner.id, "insert into review_extraction_forms (study_id, fields, outcomes, updated_by) values ($1, '[]', '[{\"id\":\"o1\",\"name\":\"VA\"}]', $2)", [s.study, s.owner.id]);
    await h.asWrite(s.owner.id, "insert into study_review_settings (study_id, dual_extraction, updated_by) values ($1, true, $2)", [s.study, s.owner.id]);
    expect(await q("select outcomes from review_extraction_forms where study_id = $1", [s.study])).toEqual([{ outcomes: [{ id: "o1", name: "VA" }] }]);
    expect(await q("select dual_extraction from study_review_settings where study_id = $1", [s.study])).toEqual([{ dual_extraction: true }]);
  });
  it("moves each copy the kept reference lacks when duplicates are merged", async () => {
    const s = await setup();
    await rec(s.owner.id, s.study, s.keep, s.owner.id, { n: 1 });
    await rec(s.owner.id, s.study, s.dup, s.owner.id, { n: 2 });
    await rec(s.editor.id, s.study, s.dup, s.editor.id, { n: 3 });
    await rec(s.owner.id, s.study, s.dup, null, { n: 4 });
    await h.asWrite(s.owner.id, "select public.study_references_merge($1, $2, $3::uuid[], '[]'::jsonb)", [s.study, s.keep, [s.dup]]);
    const rows = await q("select reviewer_id, values from review_extraction_records where study_id = $1 order by (values->>'n')::int", [s.study]);
    expect(rows).toEqual([{ reviewer_id: s.owner.id, values: { n: 1 } }, { reviewer_id: s.editor.id, values: { n: 3 } }, { reviewer_id: null, values: { n: 4 } }]);
  });
  it("can be run twice", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270319090000_review_dual_extraction.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
  });
});
