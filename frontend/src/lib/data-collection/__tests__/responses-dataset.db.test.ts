import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// 20270122090000_dc_responses_dataset.sql: datasets made from a form, linked from the form.
let db: AdminDb;
const { person, project, asWrite } = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 120_000);
afterAll(async () => { await db.close(); });

describe("responses dataset", () => {
  it("accepts a dataset made from a form and links it, dropping the link if the dataset goes", async () => {
    const owner = await person("Owner");
    const study = await project(owner.id);
    const [{ r: q }] = await asWrite(owner.id, "select public.save_study_questionnaire($1, null, 'Survey', $2::jsonb, 1, null, array['q1'], null) as r",
      [study, JSON.stringify({ v: 1, title: "Survey", language: "", rows: [] })]);
    const [{ r: f }] = await asWrite(owner.id, "select public.dc_publish_form($1, $2) as r", [study, q.questionnaire_id]);
    const ds = (await db.pool.query("insert into public.ds_datasets (study_id, name, source_format, created_by) values ($1, 'Survey responses', 'form', $2) returning id", [study, owner.id])).rows[0].id;
    await db.pool.query("update public.dc_forms set dataset_id = $2 where id = $1", [f.id, ds]);
    await db.pool.query("delete from public.ds_datasets where id = $1", [ds]);
    expect((await db.pool.query("select dataset_id from public.dc_forms where id = $1", [f.id])).rows[0].dataset_id).toBeNull();
    await expect(db.pool.query("insert into public.ds_datasets (study_id, name, source_format) values ($1, 'x', 'sav')", [study])).rejects.toThrow(/source_format/);
  });

  it("runs again safely", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270122090000_dc_responses_dataset.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
  });
});
