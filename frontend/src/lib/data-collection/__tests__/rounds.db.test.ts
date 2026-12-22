import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// 20270206090000_dc_rounds.sql: a form's round label, set by owners and editors.
let db: AdminDb;
const { person, project, asWrite } = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 120_000);
afterAll(async () => { await db.close(); });

describe("form rounds", () => {
  it("sets, trims and clears a round label, for editors only", async () => {
    const owner = await person("Owner");
    const other = await person("Other");
    const study = await project(owner.id);
    const [{ r: q }] = await asWrite(owner.id, "select public.save_study_questionnaire($1, null, 'Survey', $2::jsonb, 1, null, array['q1'], null) as r",
      [study, JSON.stringify({ v: 1, title: "Survey", language: "", rows: [] })]);
    const [{ r: f }] = await asWrite(owner.id, "select public.dc_publish_form($1, $2) as r", [study, q.questionnaire_id]);
    await asWrite(owner.id, "select public.dc_set_form_round($1, '  Baseline ')", [f.id]);
    expect((await db.pool.query("select round_label from public.dc_forms where id = $1", [f.id])).rows[0].round_label).toBe("Baseline");
    await expect(asWrite(other.id, "select public.dc_set_form_round($1, 'Follow-up')", [f.id])).rejects.toThrow(/not_allowed/);
    await expect(asWrite(owner.id, "select public.dc_set_form_round($1, $2)", [f.id, "x".repeat(61)])).rejects.toThrow(/bad_round/);
    await asWrite(owner.id, "select public.dc_set_form_round($1, '')", [f.id]);
    expect((await db.pool.query("select round_label from public.dc_forms where id = $1", [f.id])).rows[0].round_label).toBeNull();
  });

  it("runs again safely", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270206090000_dc_rounds.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
  });
});
