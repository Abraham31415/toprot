import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// supabase/migrations/20261229090000_study_questionnaires.sql: who can read and write saved questionnaires, version numbering,
// and the checks. Runs on an isolated scratch Postgres, never Supabase or production.
let db: AdminDb;
const h = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 180_000);
afterAll(async () => { await db.close(); });

async function setup() {
  const owner = await h.person("Owner", "pro"); const study = await h.project(owner.id);
  const editor = await h.person("Editor"); await h.join(owner.id, study, editor, "editor");
  const reviewer = await h.person("Reviewer"); await h.join(owner.id, study, reviewer, "reviewer");
  const stranger = await h.person("Stranger");
  const pv = (await db.pool.query("select id from public.protocol_versions where study_id = $1", [study])).rows[0].id as string;
  return { owner, study, editor, reviewer, stranger, pv };
}
const fails = async (p: Promise<unknown>) => { try { await p; return ""; } catch (e) { return (e as Error).message; } };
const SAVE = "select public.save_study_questionnaire($1, $2, $3, $4::jsonb, $5, $6, $7, $8) as r";
const save = (user: string, study: string, q: string | null, title = "Baseline", pv: string | null = null) =>
  h.asWrite<{ r: { questionnaire_id: string; version_id: string; version_number: number } }>(user, SAVE, [study, q, title, JSON.stringify({ rows: [] }), 3, pv, ["q1_age"], "first"]).then((r) => r[0].r);

describe("save_study_questionnaire", () => {
  it("creates a questionnaire with version 1, then numbers later saves 2, 3 and keeps the latest title", async () => {
    const { owner, editor, study, pv } = await setup();
    const a = await save(owner.id, study, null, "Baseline", pv);
    expect(a.version_number).toBe(1);
    expect((await save(editor.id, study, a.questionnaire_id, "Baseline v2")).version_number).toBe(2);
    expect((await save(owner.id, study, a.questionnaire_id, "Baseline final")).version_number).toBe(3);
    const q = (await db.pool.query("select title from public.study_questionnaires where id = $1", [a.questionnaire_id])).rows[0];
    expect(q.title).toBe("Baseline final");
    const v = (await db.pool.query("select version_number, title, question_count, protocol_version_id, variable_slugs, note, created_by from public.study_questionnaire_versions where questionnaire_id = $1 order by version_number", [a.questionnaire_id])).rows;
    expect(v.map((x) => x.version_number)).toEqual([1, 2, 3]);
    expect(v[0]).toMatchObject({ title: "Baseline", question_count: 3, protocol_version_id: pv, variable_slugs: ["q1_age"], note: "first", created_by: owner.id });
    expect(v[1].created_by).toBe(editor.id);
  });
  it("numbers saves made at the same time one after the other", async () => {
    const { owner, study } = await setup();
    const a = await save(owner.id, study, null);
    const made = await Promise.all(Array.from({ length: 6 }, () => save(owner.id, study, a.questionnaire_id)));
    expect(made.map((m) => m.version_number).sort((x, y) => x - y)).toEqual([2, 3, 4, 5, 6, 7]);
  });
  it("refuses reviewers, strangers, anonymous users and a questionnaire from another project", async () => {
    const { owner, reviewer, stranger, study } = await setup();
    expect(await fails(save(reviewer.id, study, null))).toMatch(/cannot change this project/);
    expect(await fails(save(stranger.id, study, null))).toMatch(/cannot change this project/);
    expect(await fails(db.asRole("anon", null, SAVE, [study, null, "x", "{}", 0, null, [], null]))).toMatch(/permission denied/);
    const other = await h.project(owner.id, "Other");
    const a = await save(owner.id, other, null);
    expect(await fails(save(owner.id, study, a.questionnaire_id))).toMatch(/not in this project/);
  });
  it("refuses a protocol version from another project", async () => {
    const { owner, study } = await setup();
    const other = await h.project(owner.id, "Other");
    const otherPv = (await db.pool.query("select id from public.protocol_versions where study_id = $1", [other])).rows[0].id as string;
    expect(await fails(save(owner.id, study, null, "x", otherPv))).toMatch(/row-level security/);
  });
});

describe("row level security", () => {
  it("members read; owners and editors rename and delete; reviewers and strangers cannot", async () => {
    const { owner, editor, reviewer, stranger, study } = await setup();
    const a = await save(owner.id, study, null);
    const read = "select v.id from public.study_questionnaire_versions v join public.study_questionnaires q on q.id = v.questionnaire_id where q.study_id = $1";
    expect(await h.as(reviewer.id, read, [study])).toHaveLength(1);
    expect(await h.as(editor.id, read, [study])).toHaveLength(1);
    expect(await h.as(stranger.id, read, [study])).toHaveLength(0);
    const rename = "update public.study_questionnaires set title = 'Renamed' where id = $1 returning id";
    expect(await h.asWrite(reviewer.id, rename, [a.questionnaire_id])).toHaveLength(0);
    expect(await h.asWrite(editor.id, rename, [a.questionnaire_id])).toHaveLength(1);
    expect(await fails(h.asWrite(owner.id, "update public.study_questionnaire_versions set title = 'x' where id = $1 returning id", [a.version_id]))).toMatch(/permission denied/);
    expect(await fails(h.asWrite(owner.id, "delete from public.study_questionnaire_versions where id = $1", [a.version_id]))).toMatch(/permission denied/);
    expect(await fails(h.asWrite(reviewer.id, "insert into public.study_questionnaires (study_id, title, created_by) values ($1, 'x', $2)", [study, reviewer.id]))).toMatch(/row-level security/);
    expect(await fails(h.asWrite(editor.id, "insert into public.study_questionnaires (study_id, title, created_by) values ($1, 'x', $2)", [study, owner.id]))).toMatch(/row-level security/);
    const del = "delete from public.study_questionnaires where id = $1 returning id";
    expect(await h.asWrite(reviewer.id, del, [a.questionnaire_id])).toHaveLength(0);
    expect(await h.asWrite(editor.id, del, [a.questionnaire_id])).toHaveLength(1);
    expect((await db.pool.query("select count(*)::int as n from public.study_questionnaire_versions where questionnaire_id = $1", [a.questionnaire_id])).rows[0].n).toBe(0);
    expect(await fails(db.asRole("anon", null, "select id from public.study_questionnaires"))).toMatch(/permission denied/);
  });
  it("refuses empty titles and oversized definitions", async () => {
    const { owner, study } = await setup();
    expect(await fails(db.pool.query("insert into public.study_questionnaires (study_id, title, created_by) values ($1, '  ', $2)", [study, owner.id]))).toMatch(/check constraint/);
    const a = await save(owner.id, study, null);
    const big = JSON.stringify({ rows: "x".repeat(900_000) });
    expect(await fails(h.asWrite(owner.id, SAVE, [study, a.questionnaire_id, "x", big, 1, null, [], null]))).toMatch(/check constraint/);
  });
  it("can run twice", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20261229090000_study_questionnaires.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
  });
});
