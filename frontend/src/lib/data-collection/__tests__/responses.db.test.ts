import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// 20270120090000_dc_response_management.sql: edits with reasons and a before/after trail, flags and voids, and a trail nobody can alter.
let db: AdminDb;
const { person, project, join, asWrite, as } = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 120_000);
afterAll(async () => { await db.close(); });

async function response(owner: string, study: string) {
  const [{ r: q }] = await asWrite(owner, "select public.save_study_questionnaire($1, null, 'Baseline', $2::jsonb, 1, null, array['q1'], null) as r",
    [study, JSON.stringify({ v: 1, title: "Baseline", language: "", rows: [] })]);
  const [{ r: f }] = await asWrite(owner, "select public.dc_publish_form($1, $2) as r", [study, q.questionnaire_id]);
  const [{ r }] = await asWrite(owner, "select public.dc_submit_response($1, $2::jsonb) as r", [f.id, JSON.stringify({ q1_age: "34", q2_sex: "1" })]);
  return r.id as string;
}

describe("response management", () => {
  it("edits with a reason and keeps each changed value", async () => {
    const owner = await person("Owner");
    const study = await project(owner.id);
    const id = await response(owner.id, study);
    await expect(asWrite(owner.id, "select public.dc_update_response($1, $2::jsonb, '')", [id, JSON.stringify({ q1_age: "43" })])).rejects.toThrow(/reason_required/);
    const [{ r }] = await asWrite(owner.id, "select public.dc_update_response($1, $2::jsonb, 'Typo on paper form') as r", [id, JSON.stringify({ q1_age: "43", q2_sex: "1" })]);
    expect(r).toEqual({ changed: 1 });
    const audit = (await db.pool.query("select action, changes, reason, actor from public.dc_response_audit where response_id = $1", [id])).rows;
    expect(audit).toEqual([{ action: "edit", changes: { q1_age: { from: "34", to: "43" } }, reason: "Typo on paper form", actor: owner.id }]);
  });

  it("flags and voids, keeps the response, and lets viewers only read", async () => {
    const owner = await person("Owner", "pro"), viewer = await person("Viewer");
    const study = await project(owner.id);
    await join(owner.id, study, viewer, "viewer");
    const id = await response(owner.id, study);
    await asWrite(owner.id, "select public.dc_flag_response($1, true, 'Check age')", [id]);
    await expect(asWrite(owner.id, "select public.dc_void_response($1, true, null)", [id])).rejects.toThrow(/reason_required/);
    await asWrite(owner.id, "select public.dc_void_response($1, true, 'Duplicate')", [id]);
    await expect(asWrite(owner.id, "select public.dc_update_response($1, '{}'::jsonb, 'x')", [id])).rejects.toThrow(/response_void/);
    expect((await db.pool.query("select status, flagged, flag_note, void_reason from public.dc_responses where id = $1", [id])).rows[0]).toEqual({ status: "void", flagged: true, flag_note: "Check age", void_reason: "Duplicate" });
    await expect(asWrite(viewer.id, "select public.dc_void_response($1, false, null)", [id])).rejects.toThrow(/not_allowed/);
    await asWrite(owner.id, "select public.dc_void_response($1, false, null)", [id]);
    const actions = (await as(viewer.id, "select action from public.dc_response_audit where response_id = $1 order by id", [id])).map((x) => x.action);
    expect(actions).toEqual(["flag", "void", "restore"]);
    await expect(as(owner.id, "delete from public.dc_response_audit where response_id = $1", [id])).rejects.toThrow(/permission denied/);
  });

  it("runs again safely", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270120090000_dc_response_management.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
  });
});
