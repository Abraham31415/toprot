/* eslint-disable @typescript-eslint/no-explicit-any -- rows from pg are untyped */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// supabase/migrations/20270305090000_merge_keeps_review_work.sql: merging duplicates keeps screening votes, extraction and appraisals.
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
  const keep = await ref("Kept"), dup = await ref("Duplicate");
  return { owner, editor, study, keep, dup };
}
const merge = (user: string, study: string, keep: string, remove: string[]) =>
  h.asWrite(user, "select public.study_references_merge($1, $2, $3::uuid[], '[]'::jsonb)", [study, keep, remove]);
const vote = (study: string, ref: string, who: string, stage: string, decision: string) =>
  q("insert into reference_screening_votes (study_id, reference_id, reviewer_id, stage, decision) values ($1, $2, $3, $4, $5)", [study, ref, who, stage, decision]);

describe("merging duplicates keeps review work", () => {
  it("moves each reviewer's votes the kept reference lacks, and keeps the kept reference's own", async () => {
    const s = await setup();
    await vote(s.study, s.keep, s.owner.id, "title_abstract", "include");
    await vote(s.study, s.dup, s.owner.id, "title_abstract", "exclude");
    await vote(s.study, s.dup, s.editor.id, "title_abstract", "include");
    await merge(s.owner.id, s.study, s.keep, [s.dup]);
    const rows = await q("select reviewer_id, decision from reference_screening_votes where study_id = $1 order by decision", [s.study]);
    expect(rows).toEqual([{ reviewer_id: s.owner.id, decision: "include" }, { reviewer_id: s.editor.id, decision: "include" }].sort((a, b) => a.decision.localeCompare(b.decision)));
    expect((await q("select reference_id from reference_screening_votes where study_id = $1", [s.study])).every((r) => r.reference_id === s.keep)).toBe(true);
  });
  it("moves the extraction record and appraisals when the kept reference has none", async () => {
    const s = await setup();
    await q("insert into review_extraction_records (study_id, reference_id, values) values ($1, $2, '{\"n\": 5}')", [s.study, s.dup]);
    await q("insert into review_rob_assessments (study_id, reference_id, tool, outcome) values ($1, $2, 'rob2', 'VA'), ($1, $3, 'rob2', 'VA'), ($1, $3, 'quadas2', '')", [s.study, s.keep, s.dup]);
    await merge(s.owner.id, s.study, s.keep, [s.dup]);
    expect(await q("select reference_id, values from review_extraction_records where study_id = $1", [s.study])).toEqual([{ reference_id: s.keep, values: { n: 5 } }]);
    const rob = await q("select reference_id, tool from review_rob_assessments where study_id = $1 order by tool", [s.study]);
    expect(rob).toEqual([{ reference_id: s.keep, tool: "quadas2" }, { reference_id: s.keep, tool: "rob2" }]);
  });
  it("keeps the kept reference's extraction when both have one, and still refuses people who cannot edit", async () => {
    const s = await setup();
    await q("insert into review_extraction_records (study_id, reference_id, values) values ($1, $2, '{\"n\": 1}'), ($1, $3, '{\"n\": 2}')", [s.study, s.keep, s.dup]);
    const stranger = await h.person("Stranger");
    await expect(merge(stranger.id, s.study, s.keep, [s.dup])).rejects.toThrow(/not_allowed/);
    await merge(s.owner.id, s.study, s.keep, [s.dup]);
    expect(await q("select values from review_extraction_records where study_id = $1", [s.study])).toEqual([{ values: { n: 1 } }]);
  });
  it("can be run twice", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270305090000_merge_keeps_review_work.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
  });
});
