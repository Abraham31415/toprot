import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// supabase/migrations/20270301090000_dual_screening.sql: one test per row level security policy, and the checks.
let db: AdminDb;
const h = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 180_000);
afterAll(async () => { await db.close(); });

async function setup() {
  const owner = await h.person("Owner", "pro"); const study = await h.project(owner.id);
  const editor = await h.person("Editor"); await h.join(owner.id, study, editor, "editor");
  const reviewer = await h.person("Reviewer"); await h.join(owner.id, study, reviewer, "reviewer");
  const stranger = await h.person("Stranger");
  const ref = async (s = study) => (await db.pool.query("insert into public.study_references (study_id, identifier_type, title) values ($1, 'manual', 'A paper') returning id", [s])).rows[0].id as string;
  return { owner, study, editor, reviewer, stranger, ref };
}
const fails = async (p: Promise<unknown>) => { try { await p; return ""; } catch (e) { return (e as Error).message; } };
const ins = "insert into public.reference_screening_votes (study_id, reference_id, reviewer_id, stage, decision, reason) values ($1, $2, $3, $4, $5, $6) returning id";

describe("reference_screening_votes", () => {
  it("owners and editors vote as themselves only; members read; others cannot", async () => {
    const { owner, study, editor, reviewer, stranger, ref } = await setup();
    const r = await ref();
    expect((await h.asWrite(owner.id, ins, [study, r, owner.id, "title_abstract", "include", ""])).length).toBe(1);
    expect((await h.asWrite(editor.id, ins, [study, r, editor.id, "title_abstract", "exclude", ""])).length).toBe(1);
    expect(await fails(h.asWrite(editor.id, ins, [study, await ref(), owner.id, "title_abstract", "include", ""]))).toMatch(/row-level security/);
    expect(await fails(h.asWrite(reviewer.id, ins, [study, r, reviewer.id, "title_abstract", "include", ""]))).toMatch(/row-level security/);
    expect((await h.as(reviewer.id, "select id from public.reference_screening_votes where study_id = $1", [study])).length).toBe(2);
    expect((await h.as(stranger.id, "select id from public.reference_screening_votes where study_id = $1", [study])).length).toBe(0);
    expect(await fails(db.asRole("anon", owner.id, "select id from public.reference_screening_votes"))).toMatch(/permission denied/);
  });
  it("lets a reviewer change and remove only their own vote", async () => {
    const { owner, study, editor, ref } = await setup();
    const r = await ref();
    await h.asWrite(owner.id, ins, [study, r, owner.id, "title_abstract", "include", ""]);
    await h.asWrite(editor.id, ins, [study, r, editor.id, "title_abstract", "include", ""]);
    const upd = "update public.reference_screening_votes set decision = 'exclude' where study_id = $1 returning reviewer_id";
    expect((await h.asWrite(editor.id, upd, [study])).map((x) => x.reviewer_id)).toEqual([editor.id]);
    const steal = "update public.reference_screening_votes set reviewer_id = $2 where study_id = $1 and reviewer_id = $3 returning id";
    expect(await fails(h.asWrite(editor.id, steal, [study, owner.id, editor.id]))).toMatch(/row-level security/);
    const del = "delete from public.reference_screening_votes where study_id = $1 returning reviewer_id";
    expect((await h.asWrite(owner.id, del, [study])).map((x) => x.reviewer_id)).toEqual([owner.id]);
  });
  it("allows one vote per reviewer, record and stage, the stage's own decisions, and a reason for a full-text exclusion", async () => {
    const { owner, study, ref } = await setup();
    const r = await ref();
    await db.pool.query(ins, [study, r, owner.id, "title_abstract", "include", ""]);
    expect(await fails(db.pool.query(ins, [study, r, owner.id, "title_abstract", "exclude", ""]))).toMatch(/duplicate key/);
    await db.pool.query(ins, [study, r, owner.id, "full_text", "include", ""]);
    expect(await fails(db.pool.query(ins, [study, await ref(), owner.id, "full_text", "maybe", ""]))).toMatch(/reference_screening_votes_decision/);
    expect(await fails(db.pool.query(ins, [study, await ref(), owner.id, "title_abstract", "not_retrieved", ""]))).toMatch(/reference_screening_votes_decision/);
    expect(await fails(db.pool.query(ins, [study, await ref(), owner.id, "full_text", "exclude", " "]))).toMatch(/reference_screening_votes_reason/);
    const other = await h.project((await h.person("O")).id, "Other");
    expect(await fails(db.pool.query(ins, [study, await ref(other), owner.id, "title_abstract", "include", ""]))).toMatch(/foreign key/);
  });
  it("goes with its reference", async () => {
    const { owner, study, ref } = await setup();
    const r = await ref();
    await db.pool.query(ins, [study, r, owner.id, "title_abstract", "include", ""]);
    await db.pool.query("delete from public.study_references where id = $1", [r]);
    expect((await db.pool.query("select id from public.reference_screening_votes where reference_id = $1", [r])).rows.length).toBe(0);
  });
});

describe("dual screening settings", () => {
  it("adds the switch, off by default, and the resolved flags", async () => {
    const { owner, study, ref } = await setup();
    await h.asWrite(owner.id, "insert into public.study_review_settings (study_id, updated_by) values ($1, $2)", [study, owner.id]);
    expect((await db.pool.query("select dual_screening from public.study_review_settings where study_id = $1", [study])).rows[0].dual_screening).toBe(false);
    const r = await ref();
    await db.pool.query("insert into public.reference_screening (study_id, reference_id, title_abstract) values ($1, $2, 'include')", [study, r]);
    const row = (await db.pool.query("select ta_resolved, ft_resolved from public.reference_screening where reference_id = $1", [r])).rows[0];
    expect(row).toEqual({ ta_resolved: false, ft_resolved: false });
  });
});
