import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "./db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// 20270124090000_admin_data_collection.sql: the admin Data collection report, for administrators only, with counts and no content.
let db: AdminDb;
const { person, project, asWrite } = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 120_000);
afterAll(async () => { await db.close(); });

const range = () => ({ p_from: new Date(Date.now() - 86_400_000).toISOString(), p_to: new Date(Date.now() + 3_600_000).toISOString() });

describe("admin data collection report", () => {
  it("counts forms, responses, datasets and exports, and shows no content", async () => {
    const admin = await db.admin("owner");
    const owner = await person("Owner");
    const study = await project(owner.id);
    const [{ r: q }] = await asWrite(owner.id, "select public.save_study_questionnaire($1, null, 'Secret survey', $2::jsonb, 1, null, array['q1'], null) as r", [study, JSON.stringify({ v: 1, title: "Secret survey", language: "", rows: [] })]);
    const [{ r: f }] = await asWrite(owner.id, "select public.dc_publish_form($1, $2) as r", [study, q.questionnaire_id]);
    await asWrite(owner.id, "select public.dc_submit_response($1, $2::jsonb)", [f.id, JSON.stringify({ q1: "confidential" })]);
    await db.pool.query("insert into public.product_events (event, props) values ('export', '{\"area\":\"data_studio\",\"format\":\"csv\"}')");
    const r = await db.rpc<{ counts: Record<string, unknown> }>("admin_data_collection", { p_actor: admin, ...range() });
    expect(r.counts.forms_published).toBeGreaterThanOrEqual(1);
    expect(r.counts.responses).toBeGreaterThanOrEqual(1);
    expect((r.counts.exports_by_format as Record<string, number>)["data_studio csv"]).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(r)).not.toMatch(/Secret survey|confidential/);
  });

  it("is refused to anyone who is not an administrator", async () => {
    const plain = await person("Plain");
    await expect(db.rpc("admin_data_collection", { p_actor: plain.id, ...range() })).rejects.toThrow();
    await expect(db.asRole("authenticated", plain.id, "select public.admin_data_collection($1, now() - interval '1 day', now())", [plain.id])).rejects.toThrow(/permission denied/);
  });

  it("runs again safely", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270124090000_admin_data_collection.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
  });
});
