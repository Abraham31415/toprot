import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// 20270110090000_research_questions.sql: objective refs and research questions, variable links, planned analyses and the objective a
// saved Data Studio result answers.
let db: AdminDb;
const { person, project, asWrite } = makeHelpers(() => db);
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

beforeAll(async () => { db = await AdminDb.create(); }, 120_000);
afterAll(async () => { await db.close(); });

const draftOf = async (study: string) =>
  (await db.pool.query("select id from public.protocol_versions where study_id = $1 and status = 'draft'", [study])).rows[0].id as string;

describe("research questions and objective links", () => {
  it("keeps each objective's ref and research question through the replace-all save", async () => {
    const owner = await person("Owner");
    const v = await draftOf(await project(owner.id));
    const rows = [
      { objective_type: "primary", description: "To determine the prevalence", ref: A },
      { objective_type: "secondary", description: "To describe risk factors", ref: B, research_question: "  What are the risk factors?  " },
      { objective_type: "secondary", description: "To compare clinics" },
    ];
    await asWrite(owner.id, "select public.replace_protocol_objectives($1, $2::jsonb)", [v, JSON.stringify(rows)]);
    const saved = (await db.pool.query("select ref, research_question, display_order from public.protocol_objectives where protocol_version_id = $1 order by display_order", [v])).rows;
    expect(saved[0].ref).toBe(A);
    expect(saved[1]).toMatchObject({ ref: B, research_question: "What are the risk factors?" });
    // A row sent without a ref gets one.
    expect(saved[2].ref).toMatch(/^[0-9a-f-]{36}$/);
    expect(saved[2].research_question).toBeNull();
    // Saving again with the same refs keeps them, although the row ids change.
    await asWrite(owner.id, "select public.replace_protocol_objectives($1, $2::jsonb)", [v, JSON.stringify(rows.slice(0, 2))]);
    const again = (await db.pool.query("select ref from public.protocol_objectives where protocol_version_id = $1 order by display_order", [v])).rows;
    expect(again.map((r) => r.ref)).toEqual([A, B]);
  });

  it("refuses two objectives with the same ref in one version, leaving the old list", async () => {
    const owner = await person("Owner");
    const v = await draftOf(await project(owner.id));
    await asWrite(owner.id, "select public.replace_protocol_objectives($1, $2::jsonb)", [v, JSON.stringify([{ objective_type: "primary", description: "Kept", ref: A }])]);
    const dup = [{ objective_type: "primary", description: "x", ref: A }, { objective_type: "secondary", description: "y", ref: A }];
    await expect(asWrite(owner.id, "select public.replace_protocol_objectives($1, $2::jsonb)", [v, JSON.stringify(dup)])).rejects.toThrow(/duplicate key/);
    const left = (await db.pool.query("select description from public.protocol_objectives where protocol_version_id = $1", [v])).rows;
    expect(left).toEqual([{ description: "Kept" }]);
  });

  it("stores the objectives each variable serves", async () => {
    const owner = await person("Owner");
    const v = await draftOf(await project(owner.id));
    const vars = [
      { variable_name: "Age", variable_slug: "age", variable_type: "continuous", role: "covariate", objective_refs: [A, B] },
      { variable_name: "Sex", variable_slug: "sex", variable_type: "binary", role: "covariate" },
    ];
    await asWrite(owner.id, "select public.replace_protocol_variables($1, $2::jsonb)", [v, JSON.stringify(vars)]);
    const saved = (await db.pool.query("select variable_slug, objective_refs from public.protocol_variables where protocol_version_id = $1 order by display_order", [v])).rows;
    expect(saved).toEqual([{ variable_slug: "age", objective_refs: [A, B] }, { variable_slug: "sex", objective_refs: [] }]);
  });

  it("saves, snapshots and restores the analysis plan like other protocol fields", async () => {
    const owner = await person("Owner");
    const v = await draftOf(await project(owner.id));
    const plan = [{ objective_ref: A, outcome: "vision_loss", exposure: "age", method: "Logistic regression" }];
    const [ok] = await asWrite(owner.id, "select public.save_protocol_section($1, $2::jsonb, $3::jsonb) as r",
      [v, JSON.stringify({ analysis_plan: [] }), JSON.stringify({ analysis_plan: plan })]);
    expect(ok.r).toEqual({ ok: true });
    const [{ id: snap }] = await asWrite(owner.id, "select public.snapshot_protocol($1, 'Before') as id", [v]);
    await db.pool.query("update public.protocol_versions set analysis_plan = '[]' where id = $1", [v]);
    await asWrite(owner.id, "select public.restore_protocol_snapshot($1)", [snap]);
    expect((await db.pool.query("select analysis_plan from public.protocol_versions where id = $1", [v])).rows[0].analysis_plan).toEqual(plan);
    await expect(db.pool.query("update public.protocol_versions set analysis_plan = '{}' where id = $1", [v])).rejects.toThrow(/analysis_plan_check/);
  });

  it("lets a saved Data Studio result name its objective, while the result itself stays locked", async () => {
    const owner = await person("Owner");
    const s = await project(owner.id);
    const ds = (await db.pool.query("insert into public.ds_datasets (study_id, name, created_by, source_format) values ($1, 'Survey', $2, 'csv') returning id", [s, owner.id])).rows[0].id;
    const ver = (await db.pool.query(
      `insert into public.ds_versions (dataset_id, study_id, version_no, storage_path, checksum, n_rows, n_cols, bytes, variables, engine_version)
       values ($1, $2, 1, 'p', $3, 10, 2, 100, '[]', 'test') returning id`, [ds, s, "a".repeat(64)])).rows[0].id;
    const a = (await db.pool.query(`insert into public.ds_analyses (study_id, dataset_id, version_id, method, title, config, result, status, engine_version)
      values ($1, $2, $3, 'ttest', 't', '{}', '{"p": 0.2}', 'completed', 'e') returning id`, [s, ds, ver])).rows[0].id;
    await db.pool.query("update public.ds_analyses set objective_ref = $2 where id = $1", [a, A]);
    expect((await db.pool.query("select objective_ref from public.ds_analyses where id = $1", [a])).rows[0].objective_ref).toBe(A);
    await expect(db.pool.query(`update public.ds_analyses set result = '{"p": 0.01}' where id = $1`, [a])).rejects.toThrow(/ds_analysis_immutable/);
  });

  it("runs again safely", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270110090000_research_questions.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
  });
});
