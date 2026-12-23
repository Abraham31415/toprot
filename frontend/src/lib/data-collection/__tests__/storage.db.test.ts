import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// 20270221090000_shared_storage_responses.sql: responses count toward the plan's one storage total, with datasets and documents.
let db: AdminDb;
const { person, project, asWrite, as } = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 120_000);
afterAll(async () => { await db.close(); });

async function openForm(owner: string, study: string) {
  const [{ r: q }] = await asWrite(owner, "select public.save_study_questionnaire($1, null, 'Baseline', $2::jsonb, 1, null, array['q1'], null) as r",
    [study, JSON.stringify({ v: 1, title: "Baseline", language: "", rows: [] })]);
  const [{ r: f }] = await asWrite(owner, "select public.dc_publish_form($1, $2) as r", [study, q.questionnaire_id]);
  return f.id as string;
}
const submit = (user: string, form: string, answers: unknown) => asWrite(user, "select public.dc_submit_response($1, $2::jsonb) as r", [form, JSON.stringify(answers)]).then((x) => x[0].r);
const usage = async (study: string) => (await db.pool.query("select public.ds_storage_usage($1) as r", [study])).rows[0].r;
const setLimit = (bytes: number) => db.pool.query("update public.ds_plan_limits set max_account_storage_bytes = $1 where plan_key = 'free'", [bytes]);

describe("responses in the shared storage total", () => {
  it("counts each response's answers across the owner's projects", async () => {
    const owner = await person("Owner", "pro");
    const a = await project(owner.id), b = await project(owner.id, "Second");
    const fa = await openForm(owner.id, a), fb = await openForm(owner.id, b);
    await submit(owner.id, fa, { q1: "yes" });
    await submit(owner.id, fb, { q1: "no" });
    const size = (await db.pool.query("select sum(bytes)::int as n from public.dc_responses where form_id in ($1, $2)", [fa, fb])).rows[0].n;
    expect(size).toBeGreaterThan(0);
    const u = await usage(a);
    expect(u).toMatchObject({ scope: "personal", response_bytes: size, dataset_bytes: 0, document_bytes: 0, account_bytes: size, project_bytes: 0 });
    const [{ r: dc }] = await as(owner.id, "select public.dc_usage($1) as r", [a]);
    expect(dc).toMatchObject({ storage_used: size, storage_scope: "personal", max_storage_bytes: 5368709120 });
  });

  it("refuses a response, or a longer edit, that would go past the total, and allows smaller edits", async () => {
    const owner = await person("Owner");
    const study = await project(owner.id);
    const form = await openForm(owner.id, study);
    const first = await submit(owner.id, form, { q1: "a".repeat(100) });
    const used = Number((await usage(study)).account_bytes);
    await setLimit(used + 20);
    try {
      await expect(submit(owner.id, form, { q1: "b".repeat(100) })).rejects.toThrow(/storage_full/);
      await expect(asWrite(owner.id, "select public.dc_update_response($1, $2::jsonb, 'typo') as r", [first.id, JSON.stringify({ q1: "a".repeat(200) })])).rejects.toThrow(/storage_full/);
      const [{ r }] = await asWrite(owner.id, "select public.dc_update_response($1, $2::jsonb, 'typo') as r", [first.id, JSON.stringify({ q1: "short" })]);
      expect(r).toMatchObject({ changed: 1 });
      expect(await submit(owner.id, form, { q1: "c" })).toMatchObject({ record_number: 2 });
    } finally {
      await setLimit(262144000);
    }
  });

  it("makes project documents check the same total, responses included", async () => {
    const owner = await person("Owner");
    const study = await project(owner.id);
    const form = await openForm(owner.id, study);
    await submit(owner.id, form, { q1: "x".repeat(500) });
    const used = Number((await usage(study)).account_bytes);
    expect(Number((await db.pool.query("select public.project_docs_account_bytes($1) as n", [study])).rows[0].n)).toBe(used);
    await setLimit(used + 10);
    try {
      await expect(db.rpc("project_doc_register", { p_actor: owner.id, p_study: study, p_name: "a.pdf", p_mime: "application/pdf", p_size: 11 })).rejects.toThrow(/storage_full/);
    } finally {
      await setLimit(262144000);
    }
  });

  it("runs again safely", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270221090000_shared_storage_responses.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
  });
});
