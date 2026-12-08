import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// supabase/migrations/20261216090000_evidence_and_inline_comments.sql: one test per row level security policy on study_evidence, the
// cell and anchor checks, and the comment functions.
let db: AdminDb;
const h = makeHelpers(() => db);

beforeAll(async () => { db = await AdminDb.create(); }, 180_000);
afterAll(async () => { await db.close(); });

async function setup() {
  const owner = await h.person("Owner", "pro"); const study = await h.project(owner.id);
  const editor = await h.person("Editor"); await h.join(owner.id, study, editor, "editor");
  const reviewer = await h.person("Reviewer"); await h.join(owner.id, study, reviewer, "reviewer");
  const viewer = await h.person("Viewer"); await h.join(owner.id, study, viewer, "viewer");
  const stranger = await h.person("Stranger");
  const ref = async (s = study) => (await db.pool.query("insert into public.study_references (study_id, identifier_type, title) values ($1, 'manual', 'A paper') returning id", [s])).rows[0].id as string;
  return { owner, study, editor, reviewer, viewer, stranger, ref };
}
const fails = async (p: Promise<unknown>) => { try { await p; return ""; } catch (e) { return (e as Error).message; } };
const insertSql = "insert into public.study_evidence (study_id, reference_id, cells, updated_by) values ($1, $2, $3, $4) returning id";

describe("study_evidence row level security", () => {
  it("select: project members read, others see nothing", async () => {
    const { owner, study, reviewer, viewer, stranger, ref } = await setup();
    await h.asWrite(owner.id, insertSql, [study, await ref(), { findings: "Lower risk" }, owner.id]);
    expect((await h.as(reviewer.id, "select id from public.study_evidence where study_id = $1", [study])).length).toBe(1);
    expect((await h.as(viewer.id, "select id from public.study_evidence where study_id = $1", [study])).length).toBe(1);
    expect((await h.as(stranger.id, "select id from public.study_evidence where study_id = $1", [study])).length).toBe(0);
  });

  it("insert: owners and editors only, and only as themselves", async () => {
    const { owner, study, editor, reviewer, stranger, ref } = await setup();
    expect((await h.asWrite(owner.id, insertSql, [study, await ref(), {}, owner.id])).length).toBe(1);
    expect((await h.asWrite(editor.id, insertSql, [study, await ref(), {}, editor.id])).length).toBe(1);
    expect(await fails(h.asWrite(reviewer.id, insertSql, [study, await ref(), {}, reviewer.id]))).toMatch(/row-level security/);
    expect(await fails(h.asWrite(stranger.id, insertSql, [study, await ref(), {}, stranger.id]))).toMatch(/row-level security/);
    expect(await fails(h.asWrite(editor.id, insertSql, [study, await ref(), {}, owner.id]))).toMatch(/row-level security/);
  });

  it("update: owners and editors only", async () => {
    const { owner, study, editor, reviewer, ref } = await setup();
    await h.asWrite(owner.id, insertSql, [study, await ref(), {}, owner.id]);
    const upd = "update public.study_evidence set cells = '{\"design\":\"Cohort\"}', updated_by = $2 where study_id = $1 returning id";
    expect((await h.asWrite(editor.id, upd, [study, editor.id])).length).toBe(1);
    expect((await h.asWrite(reviewer.id, upd, [study, reviewer.id])).length).toBe(0);
    expect(await fails(h.asWrite(editor.id, upd, [study, owner.id]))).toMatch(/row-level security/);
  });

  it("delete: owners and editors only", async () => {
    const { owner, study, reviewer, ref } = await setup();
    await h.asWrite(owner.id, insertSql, [study, await ref(), {}, owner.id]);
    const del = "delete from public.study_evidence where study_id = $1 returning id";
    expect((await h.asWrite(reviewer.id, del, [study])).length).toBe(0);
    expect((await h.asWrite(owner.id, del, [study])).length).toBe(1);
  });

  it("refuses unknown columns, non-text values, long cells, a reference of another project and duplicates; anon is denied", async () => {
    const { owner, study, ref } = await setup();
    const r = await ref();
    expect(await fails(db.pool.query(insertSql, [study, r, { verdict: "x" }, owner.id]))).toMatch(/check constraint/);
    expect(await fails(db.pool.query(insertSql, [study, r, { design: 5 }, owner.id]))).toMatch(/check constraint/);
    expect(await fails(db.pool.query(insertSql, [study, r, { notes: "x".repeat(4001) }, owner.id]))).toMatch(/check constraint/);
    const other = await h.project(owner.id, "Other");
    expect(await fails(db.pool.query(insertSql, [study, await ref(other), {}, owner.id]))).toMatch(/foreign key/);
    await db.pool.query(insertSql, [study, r, {}, owner.id]);
    expect(await fails(db.pool.query(insertSql, [study, r, {}, owner.id]))).toMatch(/duplicate key/);
    expect(await fails(db.asRole("anon", owner.id, "select id from public.study_evidence"))).toMatch(/permission denied/);
  });

  it("goes when its reference is deleted", async () => {
    const { owner, study, ref } = await setup();
    const r = await ref();
    await db.pool.query(insertSql, [study, r, {}, owner.id]);
    await db.pool.query("delete from public.study_references where id = $1", [r]);
    expect((await db.pool.query("select id from public.study_evidence where reference_id = $1", [r])).rows.length).toBe(0);
  });
});

describe("inline manuscript comments", () => {
  async function withManuscript() {
    const s = await setup();
    const ms = (await db.pool.query("insert into public.manuscripts (study_id, title, template, created_by) values ($1, 'Draft', 'blank', $2) returning id", [s.study, s.owner.id])).rows[0].id as string;
    return { ...s, ms };
  }
  const anchor = { exact: "the prevalence was 12%", prefix: "In Kampala, ", suffix: " among adults" };

  it("a reviewer anchors a thread to a passage; the editor's list and the review overview both carry the anchor", async () => {
    const { owner, study, reviewer, viewer, ms } = await withManuscript();
    const t = await db.rpc<{ thread_id: string }>("collab_comment_add", { p_actor: reviewer.id, p_study: study, p_section: `manuscript:${ms}`, p_body: "Cite the source.", p_thread: null, p_anchor: anchor });
    await db.rpc("collab_comment_add", { p_actor: owner.id, p_study: study, p_section: `manuscript:${ms}`, p_body: "Added.", p_thread: t.thread_id });
    const list = await db.rpc<{ id: string; anchor: typeof anchor; comments: { body: string }[] }[]>("collab_manuscript_threads", { p_actor: viewer.id, p_study: study, p_manuscript: ms });
    expect(list).toHaveLength(1);
    expect(list[0].anchor).toEqual(anchor);
    expect(list[0].comments.map((c) => c.body)).toEqual(["Cite the source.", "Added."]);
    const ov = await db.rpc<{ threads: { anchor: unknown }[] }>("collab_review_overview", { p_actor: owner.id, p_study: study });
    expect(ov.threads[0].anchor).toEqual(anchor);
    const note = (await db.pool.query("select link from public.notifications where user_id = $1 and kind = 'comment' order by created_at desc limit 1", [owner.id])).rows[0];
    expect(note.link).toBe(`/studies/${study}/writing/${ms}`);
  });

  it("keeps working without an anchor, as the code already deployed calls it", async () => {
    const { owner, study, ms } = await withManuscript();
    const t = await db.rpc<{ thread_id: string }>("collab_comment_add", { p_actor: owner.id, p_study: study, p_section: `manuscript:${ms}`, p_body: "General note.", p_thread: null });
    expect(t.thread_id).toBeTruthy();
    expect((await db.pool.query("select anchor from public.review_threads where id = $1", [t.thread_id])).rows[0].anchor).toBeNull();
  });

  it("refuses bad anchors, anchors outside a manuscript, a manuscript of another project, viewers and strangers", async () => {
    const { owner, study, viewer, stranger, ms } = await withManuscript();
    const add = (actor: string, section: string, a: unknown) => db.rpc("collab_comment_add", { p_actor: actor, p_study: study, p_section: section, p_body: "x", p_thread: null, p_anchor: a });
    await db.rpcFails("collab_comment_add", { p_actor: owner.id, p_study: study, p_section: "general", p_body: "x", p_thread: null, p_anchor: anchor }, "invalid_anchor");
    for (const bad of [{ exact: "" }, { exact: "x".repeat(1001) }, { exact: "x", extra: 1 }, { exact: "x", prefix: "y".repeat(81) }, { exact: 3 }]) {
      expect(await fails(add(owner.id, `manuscript:${ms}`, bad))).toMatch(/invalid_anchor/);
    }
    const other = await h.project(owner.id, "Other");
    const otherMs = (await db.pool.query("insert into public.manuscripts (study_id, title, template, created_by) values ($1, 'Other', 'blank', $2) returning id", [other, owner.id])).rows[0].id as string;
    expect(await fails(add(owner.id, `manuscript:${otherMs}`, anchor))).toMatch(/invalid_section/);
    expect(await fails(add(viewer.id, `manuscript:${ms}`, anchor))).toMatch(/not_allowed/);
    expect(await fails(add(stranger.id, `manuscript:${ms}`, anchor))).toMatch(/not_allowed/);
    await db.rpcFails("collab_manuscript_threads", { p_actor: stranger.id, p_study: study, p_manuscript: ms }, "forbidden");
    expect(await fails(db.pool.query("insert into public.review_threads (study_id, section, anchor) values ($1, 'general', $2)", [study, anchor]))).toMatch(/check constraint/);
  });

  it("is callable only by the server", async () => {
    const { owner, study, ms } = await withManuscript();
    expect(await fails(db.asRole("authenticated", owner.id, "select public.collab_manuscript_threads($1, $2, $3)", [owner.id, study, ms]))).toMatch(/permission denied/);
    expect(await fails(db.asRole("authenticated", owner.id, "select public.collab_comment_add($1, $2, 'general', 'x', null, null)", [owner.id, study]))).toMatch(/permission denied/);
  });
});
