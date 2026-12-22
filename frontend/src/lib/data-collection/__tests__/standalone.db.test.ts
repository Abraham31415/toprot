import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// 20270123090000_dc_standalone.sql: data collection projects outside the research project limit, and moving a questionnaire with its
// form, responses and dataset into a research project.
let db: AdminDb;
const { person, project, join, asWrite, as } = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 120_000);
afterAll(async () => { await db.close(); });

const collection = async (owner: string) => (await db.pool.query("insert into public.studies (owner_id, title, kind) values ($1, 'Clinic survey', 'collection') returning id", [owner])).rows[0].id as string;

describe("data collection projects", () => {
  it("do not count toward the plan's research projects", async () => {
    const owner = await person("Owner");
    for (let i = 0; i < 3; i++) await project(owner.id);
    await expect(db.pool.query("insert into public.studies (owner_id, title) values ($1, 'Fourth')", [owner.id])).rejects.toThrow(/plan_project_limit/);
    expect(await collection(owner.id)).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("move a questionnaire with its form, responses, history and dataset into a research project", async () => {
    const owner = await person("Owner", "pro"), viewer = await person("Viewer");
    const source = await collection(owner.id);
    const target = await project(owner.id);
    await join(owner.id, target, viewer, "viewer");
    const [{ r: q }] = await asWrite(owner.id, "select public.save_study_questionnaire($1, null, 'Survey', $2::jsonb, 1, null, array['q1'], null) as r",
      [source, JSON.stringify({ v: 1, title: "Survey", language: "", rows: [] })]);
    const [{ r: f }] = await asWrite(owner.id, "select public.dc_publish_form($1, $2) as r", [source, q.questionnaire_id]);
    const [{ r: resp }] = await asWrite(owner.id, "select public.dc_submit_response($1, $2::jsonb) as r", [f.id, JSON.stringify({ q1: "1" })]);
    await asWrite(owner.id, "select public.dc_flag_response($1, true, 'check')", [resp.id]);
    const ds = (await db.pool.query("insert into public.ds_datasets (study_id, name, source_format) values ($1, 'Survey responses', 'form') returning id", [source])).rows[0].id;
    await db.pool.query(`insert into public.ds_versions (dataset_id, study_id, version_no, storage_path, checksum, n_rows, n_cols, bytes, variables, engine_version)
      values ($1, $2, 1, 'x', $3, 1, 1, 10, '[]', 'test')`, [ds, source, "a".repeat(64)]);
    await db.pool.query("update public.dc_forms set dataset_id = $2 where id = $1", [f.id, ds]);

    await expect(asWrite(viewer.id, "select public.dc_move_questionnaire($1, $2)", [q.questionnaire_id, target])).rejects.toThrow(/not_allowed/);
    const [{ r }] = await asWrite(owner.id, "select public.dc_move_questionnaire($1, $2) as r", [q.questionnaire_id, target]);
    expect(r).toEqual({ moved: true, datasets: 1 });
    for (const [table, where] of [["study_questionnaires", `id = '${q.questionnaire_id}'`], ["study_questionnaire_versions", `questionnaire_id = '${q.questionnaire_id}'`], ["dc_forms", `id = '${f.id}'`],
      ["dc_responses", `id = '${resp.id}'`], ["dc_response_audit", `response_id = '${resp.id}'`], ["ds_datasets", `id = '${ds}'`], ["ds_versions", `dataset_id = '${ds}'`]]) {
      expect((await db.pool.query(`select distinct study_id from public.${table} where ${where}`)).rows, table).toEqual([{ study_id: target }]);
    }
    expect((await as(viewer.id, "select count(*)::int as n from public.dc_responses where study_id = $1", [target]))[0].n).toBe(1);
    // Versions are still immutable otherwise.
    await expect(db.pool.query("update public.ds_versions set n_rows = 5 where dataset_id = $1", [ds])).rejects.toThrow(/ds_version_immutable/);
  });

  it("move only out of a data collection project, into a research project", async () => {
    const owner = await person("Owner", "pro");
    const a = await project(owner.id), b = await project(owner.id), c = await collection(owner.id);
    const [{ r: q }] = await asWrite(owner.id, "select public.save_study_questionnaire($1, null, 'S', $2::jsonb, 1, null, array['q1'], null) as r", [a, JSON.stringify({ v: 1, title: "S", language: "", rows: [] })]);
    await expect(asWrite(owner.id, "select public.dc_move_questionnaire($1, $2)", [q.questionnaire_id, b])).rejects.toThrow(/not_a_collection/);
    const [{ r: q2 }] = await asWrite(owner.id, "select public.save_study_questionnaire($1, null, 'S', $2::jsonb, 1, null, array['q1'], null) as r", [c, JSON.stringify({ v: 1, title: "S", language: "", rows: [] })]);
    const c2 = await collection(owner.id);
    await expect(asWrite(owner.id, "select public.dc_move_questionnaire($1, $2)", [q2.questionnaire_id, c2])).rejects.toThrow(/bad_target/);
  });

  it("runs again safely", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270123090000_dc_standalone.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
  });
});
