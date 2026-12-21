import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// 20270118090000_data_collection_forms.sql: publishing, opening and closing forms within the plan's open-form limit.
let db: AdminDb;
const { person, project, join, asWrite, as } = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 120_000);
afterAll(async () => { await db.close(); });

async function saveQuestionnaire(asW: typeof asWrite, user: string, study: string, title = "Baseline", existing: string | null = null) {
  const [{ r }] = await asW(user, "select public.save_study_questionnaire($1, $2, $3, $4::jsonb, 2, null, array['q1'], null) as r",
    [study, existing, title, JSON.stringify({ v: 1, title, language: "", rows: [] })]);
  return r as { questionnaire_id: string; version_number: number };
}
const questionnaire = (user: string, study: string, title = "Baseline", existing: string | null = null) => saveQuestionnaire(asWrite, user, study, title, existing);
const publish = (user: string, study: string, q: string) => asWrite(user, "select public.dc_publish_form($1, $2) as r", [study, q]).then((x) => x[0].r as { id: string; status: string });
const setStatus = (user: string, form: string, s: string) => asWrite(user, "select public.dc_set_form_status($1, $2) as r", [form, s]);

describe("published forms", () => {
  it("publishes the latest version, moves to a newer one, and closes and reopens", async () => {
    const owner = await person("Owner");
    const study = await project(owner.id);
    const q = await questionnaire(owner.id, study);
    const f = await publish(owner.id, study, q.questionnaire_id);
    expect(f.status).toBe("open");
    await questionnaire(owner.id, study, "Baseline v2", q.questionnaire_id);
    const again = await publish(owner.id, study, q.questionnaire_id);
    expect(again.id).toBe(f.id);
    const row = (await db.pool.query("select f.title, v.version_number from public.dc_forms f join public.study_questionnaire_versions v on v.id = f.questionnaire_version_id where f.id = $1", [f.id])).rows[0];
    expect(row).toEqual({ title: "Baseline v2", version_number: 2 });
    await setStatus(owner.id, f.id, "closed");
    expect((await db.pool.query("select status, closed_at is not null as c from public.dc_forms where id = $1", [f.id])).rows[0]).toEqual({ status: "closed", c: true });
    await setStatus(owner.id, f.id, "open");
  });

  it("keeps a free plan to one open form across the owner's projects", async () => {
    const owner = await person("Owner");
    const a = await project(owner.id), b = await project(owner.id);
    const qa = await questionnaire(owner.id, a), qb = await questionnaire(owner.id, b);
    const fa = await publish(owner.id, a, qa.questionnaire_id);
    await expect(publish(owner.id, b, qb.questionnaire_id)).rejects.toThrow(/open_form_limit/);
    await setStatus(owner.id, fa.id, "closed");
    const fb = await publish(owner.id, b, qb.questionnaire_id);
    await expect(setStatus(owner.id, fa.id, "open")).rejects.toThrow(/open_form_limit/);
    const [{ r: usage }] = await as(owner.id, "select public.dc_usage($1) as r", [a]);
    expect(usage).toMatchObject({ plan: "free", max_open_forms: 1, open_forms: 1, max_responses_per_month: 100, responses_this_month: 0 });
    expect(fb.status).toBe("open");
  });

  it("lets editors publish, keeps viewers out, and allows no direct writes", async () => {
    const owner = await person("Owner", "pro");
    const editor = await person("Editor"), viewer = await person("Viewer");
    const study = await project(owner.id);
    await join(owner.id, study, editor, "editor");
    await join(owner.id, study, viewer, "viewer");
    const q = await questionnaire(owner.id, study);
    const f = await publish(editor.id, study, q.questionnaire_id);
    await expect(setStatus(viewer.id, f.id, "closed")).rejects.toThrow(/not_allowed/);
    await expect(as(owner.id, "update public.dc_forms set status = 'closed' where id = $1", [f.id])).rejects.toThrow(/permission denied/);
    expect((await as(viewer.id, "select count(*)::int as n from public.dc_forms where study_id = $1", [study]))[0].n).toBe(1);
  });

  it("runs again safely", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270118090000_data_collection_forms.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
  });
});
