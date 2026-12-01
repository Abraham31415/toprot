import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// supabase/migrations/20261206090000_project_context.sql: one test per row level security policy, plus the missing delete grant.
let db: AdminDb;
const h = makeHelpers(() => db);
const insertSql = "insert into public.project_contexts (study_id, body, updated_by) values ($1, 'Aims', $2) returning study_id";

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

describe("project_contexts row level security", () => {
  it("select: project members read, others see nothing", async () => {
    const { owner, study, reviewer, stranger } = await setup();
    await h.asWrite(owner.id, insertSql, [study, owner.id]);
    expect((await h.as(reviewer.id, "select body from public.project_contexts where study_id = $1", [study]))).toEqual([{ body: "Aims" }]);
    expect((await h.as(stranger.id, "select body from public.project_contexts where study_id = $1", [study])).length).toBe(0);
  });

  it("insert: owners and editors only, and only as themselves", async () => {
    const a = await setup();
    expect(await fails(h.asWrite(a.reviewer.id, insertSql, [a.study, a.reviewer.id]))).toMatch(/row-level security/);
    expect(await fails(h.asWrite(a.stranger.id, insertSql, [a.study, a.stranger.id]))).toMatch(/row-level security/);
    expect(await fails(h.asWrite(a.editor.id, insertSql, [a.study, a.owner.id]))).toMatch(/row-level security/);
    expect((await h.asWrite(a.editor.id, insertSql, [a.study, a.editor.id])).length).toBe(1);
    const b = await setup();
    expect((await h.asWrite(b.owner.id, insertSql, [b.study, b.owner.id])).length).toBe(1);
  });

  it("update: owners and editors only, and the revision check refuses a stale save", async () => {
    const { owner, study, editor, reviewer } = await setup();
    await h.asWrite(owner.id, insertSql, [study, owner.id]);
    const upd = "update public.project_contexts set body = 'New', revision = revision + 1, updated_by = $2 where study_id = $1 and revision = $3 returning revision";
    expect((await h.asWrite(reviewer.id, upd, [study, reviewer.id, 1])).length).toBe(0);
    expect(await fails(h.asWrite(editor.id, upd, [study, owner.id, 1]))).toMatch(/row-level security/);
    expect(await h.asWrite(editor.id, upd, [study, editor.id, 1])).toEqual([{ revision: 2 }]);
    expect((await h.asWrite(owner.id, upd, [study, owner.id, 1])).length).toBe(0);
  });

  it("delete: nobody; anonymous users see nothing; the size limit holds", async () => {
    const { owner, study } = await setup();
    await h.asWrite(owner.id, insertSql, [study, owner.id]);
    expect(await fails(h.asWrite(owner.id, "delete from public.project_contexts where study_id = $1 returning study_id", [study]))).toMatch(/permission denied/);
    expect(await fails(db.asRole("anon", owner.id, "select body from public.project_contexts"))).toMatch(/permission denied/);
    expect(await fails(db.pool.query("update public.project_contexts set body = repeat('x', 20001) where study_id = $1", [study]))).toMatch(/check constraint/);
  });
});
