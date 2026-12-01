import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// supabase/migrations/20261203090000_reporting_checklists.sql: one test per row level security policy.
let db: AdminDb;
const h = makeHelpers(() => db);
const insertSql = "insert into public.reporting_checklist_items (study_id, checklist, item_key, status, updated_by) values ($1, 'strobe', $2, 'reported', $3) returning id";

beforeAll(async () => { db = await AdminDb.create(); }, 180_000);
afterAll(async () => { await db.close(); });

async function setup() {
  const owner = await h.person("Owner", "pro"); const study = await h.project(owner.id);
  const editor = await h.person("Editor"); await h.join(owner.id, study, editor, "editor");
  const reviewer = await h.person("Reviewer"); await h.join(owner.id, study, reviewer, "reviewer");
  const stranger = await h.person("Stranger");
  return { owner, study, editor, reviewer, stranger };
}
const fails = async (p: Promise<unknown>) => { try { await p; return ""; } catch (e) { return (e as Error).message; } };

describe("reporting_checklist_items row level security", () => {
  it("select: project members read, others see nothing", async () => {
    const { owner, study, reviewer, stranger } = await setup();
    await h.asWrite(owner.id, insertSql, [study, "1", owner.id]);
    expect((await h.as(reviewer.id, "select id from public.reporting_checklist_items where study_id = $1", [study])).length).toBe(1);
    expect((await h.as(stranger.id, "select id from public.reporting_checklist_items where study_id = $1", [study])).length).toBe(0);
  });

  it("insert: owners and editors only, and only as themselves", async () => {
    const { owner, study, editor, reviewer, stranger } = await setup();
    expect((await h.asWrite(owner.id, insertSql, [study, "1", owner.id])).length).toBe(1);
    expect((await h.asWrite(editor.id, insertSql, [study, "2", editor.id])).length).toBe(1);
    expect(await fails(h.asWrite(reviewer.id, insertSql, [study, "3", reviewer.id]))).toMatch(/row-level security/);
    expect(await fails(h.asWrite(stranger.id, insertSql, [study, "4", stranger.id]))).toMatch(/row-level security/);
    expect(await fails(h.asWrite(editor.id, insertSql, [study, "5", owner.id]))).toMatch(/row-level security/);
  });

  it("update: owners and editors only", async () => {
    const { owner, study, editor, reviewer } = await setup();
    await h.asWrite(owner.id, insertSql, [study, "1", owner.id]);
    const upd = "update public.reporting_checklist_items set status = 'unsure', updated_by = $2 where study_id = $1 returning id";
    expect((await h.asWrite(editor.id, upd, [study, editor.id])).length).toBe(1);
    expect((await h.asWrite(reviewer.id, upd, [study, reviewer.id])).length).toBe(0);
    expect(await fails(h.asWrite(editor.id, upd, [study, owner.id]))).toMatch(/row-level security/);
  });

  it("delete: owners and editors only", async () => {
    const { owner, study, reviewer } = await setup();
    await h.asWrite(owner.id, insertSql, [study, "1", owner.id]);
    const del = "delete from public.reporting_checklist_items where study_id = $1 returning id";
    expect((await h.asWrite(reviewer.id, del, [study])).length).toBe(0);
    expect((await h.asWrite(owner.id, del, [study])).length).toBe(1);
  });

  it("CONSORT 2025 migration moves existing CONSORT marks to the 2010 list and accepts both ids", async () => {
    const { owner, study } = await setup();
    await db.pool.query("insert into public.reporting_checklist_items (study_id, checklist, item_key, status) values ($1, 'consort', '5', 'reported')", [study]);
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20261209090000_consort_2025.sql"), "utf8");
    await db.pool.query(sql);
    const rows = (await db.pool.query("select checklist, item_key, status from public.reporting_checklist_items where study_id = $1", [study])).rows;
    expect(rows).toEqual([{ checklist: "consort2010", item_key: "5", status: "reported" }]);
    expect((await h.asWrite(owner.id, "insert into public.reporting_checklist_items (study_id, checklist, item_key, status, updated_by) values ($1, 'consort', '5a', 'reported', $2) returning id", [study, owner.id])).length).toBe(1);
  });

  it("refuses unknown checklists, item numbers and statuses, and anonymous access", async () => {
    const { owner, study } = await setup();
    expect(await fails(db.pool.query("insert into public.reporting_checklist_items (study_id, checklist, item_key) values ($1, 'moose', '1')", [study]))).toMatch(/check constraint/);
    expect(await fails(db.pool.query("insert into public.reporting_checklist_items (study_id, checklist, item_key) values ($1, 'strobe', '1; drop')", [study]))).toMatch(/check constraint/);
    expect(await fails(db.pool.query("insert into public.reporting_checklist_items (study_id, checklist, item_key, status) values ($1, 'strobe', '1', 'great')", [study]))).toMatch(/check constraint/);
    expect(await fails(db.asRole("anon", owner.id, "select id from public.reporting_checklist_items"))).toMatch(/permission denied/);
  });
});
