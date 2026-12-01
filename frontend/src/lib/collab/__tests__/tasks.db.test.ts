import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "./helpers";

// supabase/migrations/20261207090000_review_tasks.sql: one test per row level security policy, plus the guard trigger.
let db: AdminDb;
const h = makeHelpers(() => db);
const insertSql = "insert into public.review_tasks (study_id, title, created_by, comment_id, assignee_id) values ($1, $2, $3, $4, $5) returning id, thread_id";

beforeAll(async () => { db = await AdminDb.create(); }, 180_000);
afterAll(async () => { await db.close(); });

async function setup() {
  const owner = await h.person("Owner", "pro"); const study = await h.project(owner.id);
  const editor = await h.person("Editor"); await h.join(owner.id, study, editor, "editor");
  const supervisor = await h.person("Supervisor", "free", "supervisor"); await h.join(owner.id, study, supervisor, "reviewer");
  const viewer = await h.person("Viewer"); await h.join(owner.id, study, viewer, "viewer");
  const stranger = await h.person("Stranger");
  const { thread_id: thread } = await db.rpc<{ thread_id: string }>("collab_comment_add", { p_actor: supervisor.id, p_study: study, p_section: "general", p_body: "Justify the sample size." });
  const comment = (await db.pool.query("select id from public.review_comments where thread_id = $1", [thread])).rows[0].id as string;
  return { owner, study, editor, supervisor, viewer, stranger, thread, comment };
}
const fails = async (p: Promise<unknown>) => { try { await p; return ""; } catch (e) { return (e as Error).message; } };

describe("review_tasks row level security", () => {
  it("select: every member reads, others see nothing", async () => {
    const { study, supervisor, viewer, stranger, comment } = await setup();
    await h.asWrite(supervisor.id, insertSql, [study, "Justify", supervisor.id, comment, null]);
    expect((await h.as(viewer.id, "select id from public.review_tasks where study_id = $1", [study])).length).toBe(1);
    expect((await h.as(stranger.id, "select id from public.review_tasks where study_id = $1", [study])).length).toBe(0);
  });

  it("insert: owners, editors and supervisors, only as themselves; the thread comes from the comment", async () => {
    const { owner, study, editor, supervisor, viewer, stranger, thread, comment } = await setup();
    const [row] = await h.asWrite(supervisor.id, insertSql, [study, "From a comment", supervisor.id, comment, editor.id]);
    expect(row.thread_id).toBe(thread);
    expect((await h.asWrite(owner.id, insertSql, [study, "Owner task", owner.id, null, null])).length).toBe(1);
    expect((await h.asWrite(editor.id, insertSql, [study, "Editor task", editor.id, null, owner.id])).length).toBe(1);
    expect(await fails(h.asWrite(viewer.id, insertSql, [study, "No", viewer.id, null, null]))).toMatch(/row-level security/);
    expect(await fails(h.asWrite(stranger.id, insertSql, [study, "No", stranger.id, null, null]))).toMatch(/row-level security/);
    expect(await fails(h.asWrite(editor.id, insertSql, [study, "No", owner.id, null, null]))).toMatch(/row-level security/);
  });

  it("update: owners, editors and supervisors; completion is stamped by the database", async () => {
    const { owner, study, editor, supervisor, viewer } = await setup();
    const [t] = await h.asWrite(owner.id, insertSql, [study, "Fix", owner.id, null, null]);
    const done = "update public.review_tasks set status = 'done' where id = $1 returning completed_by, completed_at";
    expect((await h.asWrite(viewer.id, done, [t.id])).length).toBe(0);
    const [r] = await h.asWrite(editor.id, done, [t.id]);
    expect(r.completed_by).toBe(editor.id);
    expect(r.completed_at).not.toBeNull();
    const [re] = await h.asWrite(supervisor.id, "update public.review_tasks set status = 'open' where id = $1 returning completed_by", [t.id]);
    expect(re.completed_by).toBeNull();
    expect(await fails(h.asWrite(editor.id, "update public.review_tasks set created_by = $2 where id = $1", [t.id, editor.id]))).toMatch(/task_immutable_fields/);
  });

  it("delete: owners and editors any task, supervisors only their own", async () => {
    const { owner, study, editor, supervisor, viewer } = await setup();
    const [mine] = await h.asWrite(supervisor.id, insertSql, [study, "Mine", supervisor.id, null, null]);
    const [theirs] = await h.asWrite(owner.id, insertSql, [study, "Theirs", owner.id, null, null]);
    const del = "delete from public.review_tasks where id = $1 returning id";
    expect((await h.asWrite(supervisor.id, del, [theirs.id])).length).toBe(0);
    expect((await h.asWrite(viewer.id, del, [mine.id])).length).toBe(0);
    expect((await h.asWrite(supervisor.id, del, [mine.id])).length).toBe(1);
    expect((await h.asWrite(editor.id, del, [theirs.id])).length).toBe(1);
  });

  it("guards: assignee must edit the project, comment must be in the project; assignment notifies; anonymous denied", async () => {
    const { owner, study, editor, supervisor, viewer } = await setup();
    expect(await fails(h.asWrite(owner.id, insertSql, [study, "x", owner.id, null, supervisor.id]))).toMatch(/task_assignee_not_editor/);
    expect(await fails(h.asWrite(owner.id, insertSql, [study, "x", owner.id, null, viewer.id]))).toMatch(/task_assignee_not_editor/);
    const other = await setup();
    expect(await fails(h.asWrite(owner.id, insertSql, [study, "x", owner.id, other.comment, null]))).toMatch(/task_comment_not_in_project/);
    expect(await fails(h.asWrite(owner.id, insertSql, [study, "   ", owner.id, null, null]))).toMatch(/check constraint/);
    await h.asWrite(supervisor.id, insertSql, [study, "Please fix", supervisor.id, null, editor.id]);
    const notes = (await db.pool.query("select kind, title from public.notifications where user_id = $1 and kind = 'task_assigned'", [editor.id])).rows;
    expect(notes).toHaveLength(1);
    expect(notes[0].title).toMatch(/^Task assigned to you on /);
    expect(await fails(db.asRole("anon", owner.id, "select id from public.review_tasks"))).toMatch(/permission denied/);
  });
});
