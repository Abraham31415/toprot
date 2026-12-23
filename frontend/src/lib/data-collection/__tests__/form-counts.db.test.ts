import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// 20270226090000_dashboard_form_counts.sql: one query counts the responses of several forms, under the caller's own access.
let db: AdminDb;
const { person, project, asWrite, as } = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 120_000);
afterAll(async () => { await db.close(); });

async function openForm(user: string, study: string) {
  const [{ r }] = await asWrite(user, "select public.save_study_questionnaire($1, null, 'Baseline', $2::jsonb, 2, null, array['q1'], null) as r",
    [study, JSON.stringify({ v: 1, title: "Baseline", language: "", rows: [] })]);
  const [{ f }] = await asWrite(user, "select public.dc_publish_form($1, $2) as f", [study, (r as { questionnaire_id: string }).questionnaire_id]);
  return (f as { id: string }).id;
}
async function respond(form: string, study: string, n: number, status = "complete") {
  await db.pool.query("insert into public.dc_responses (form_id, study_id, record_number, status) values ($1, $2, $3, $4)", [form, study, n, status]);
}

describe("response counts for the dashboard", () => {
  it("counts responses per form, leaves out voided ones, and shows nothing to someone without access", async () => {
    const owner = await person("Owner", "pro"), other = await person("Other");
    const a = await project(owner.id), b = await project(owner.id);
    const fa = await openForm(owner.id, a), fb = await openForm(owner.id, b);
    await respond(fa, a, 1); await respond(fa, a, 2); await respond(fa, a, 3, "void"); await respond(fb, b, 1, "incomplete");
    const rows = await as(owner.id, "select form_id, responses from public.dc_form_response_counts($1::uuid[]) order by responses desc", [[fa, fb]]);
    expect(rows.map((r: { form_id: string; responses: string }) => [r.form_id, Number(r.responses)])).toEqual([[fa, 2], [fb, 1]]);
    expect(await as(other.id, "select * from public.dc_form_response_counts($1::uuid[])", [[fa, fb]])).toEqual([]);
  });
});
