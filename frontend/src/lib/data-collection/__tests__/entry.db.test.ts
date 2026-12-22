import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// 20270119090000_dc_web_entry.sql: team members save responses to open forms, numbered in order, within the month's limit.
let db: AdminDb;
const { person, project, join, asWrite, as } = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 120_000);
afterAll(async () => { await db.close(); });

async function openForm(owner: string, study: string) {
  const [{ r: q }] = await asWrite(owner, "select public.save_study_questionnaire($1, null, 'Baseline', $2::jsonb, 1, null, array['q1'], null) as r",
    [study, JSON.stringify({ v: 1, title: "Baseline", language: "", rows: [] })]);
  const [{ r: f }] = await asWrite(owner, "select public.dc_publish_form($1, $2) as r", [study, q.questionnaire_id]);
  return f.id as string;
}
const submit = (user: string, form: string, answers: unknown) => asWrite(user, "select public.dc_submit_response($1, $2::jsonb) as r", [form, JSON.stringify(answers)]).then((x) => x[0].r);

describe("web data entry", () => {
  it("numbers responses in order and records who entered them", async () => {
    const owner = await person("Owner", "pro"), editor = await person("Editor"), viewer = await person("Viewer");
    const study = await project(owner.id);
    await join(owner.id, study, editor, "editor");
    await join(owner.id, study, viewer, "viewer");
    const form = await openForm(owner.id, study);
    expect(await submit(owner.id, form, { q1_smoke: "1" })).toMatchObject({ record_number: 1 });
    expect(await submit(editor.id, form, { q1_smoke: "0" })).toMatchObject({ record_number: 2 });
    await expect(submit(viewer.id, form, { q1_smoke: "0" })).rejects.toThrow(/not_allowed/);
    const rows = (await db.pool.query("select record_number, entered_by, source, answers from public.dc_responses where form_id = $1 order by 1", [form])).rows;
    expect(rows.map((r) => [r.record_number, r.entered_by, r.source])).toEqual([[1, owner.id, "team"], [2, editor.id, "team"]]);
    const [{ r: counts }] = await as(viewer.id, "select public.dc_form_counts($1) as r", [study]);
    expect(counts).toEqual({ [form]: 2 });
  });

  it("refuses closed forms, odd records and responses past the month's limit", async () => {
    const owner = await person("Owner");
    const study = await project(owner.id);
    const form = await openForm(owner.id, study);
    await expect(submit(owner.id, form, { "Bad Name": "1" })).rejects.toThrow(/bad_record/);
    await expect(submit(owner.id, form, { q1: 1 })).rejects.toThrow(/bad_record/);
    await db.pool.query("update public.dc_plan_limits set max_responses_per_month = 1 where plan_key = 'free'");
    try {
      await submit(owner.id, form, { q1: "1" });
      await expect(submit(owner.id, form, { q1: "2" })).rejects.toThrow(/response_limit/);
    } finally {
      await db.pool.query("update public.dc_plan_limits set max_responses_per_month = 100 where plan_key = 'free'");
    }
    await asWrite(owner.id, "select public.dc_set_form_status($1, 'closed')", [form]);
    await expect(submit(owner.id, form, { q1: "1" })).rejects.toThrow(/form_closed/);
  });

  it("runs again safely", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270119090000_dc_web_entry.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
  });
});
