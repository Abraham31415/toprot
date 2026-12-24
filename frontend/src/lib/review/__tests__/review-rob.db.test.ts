import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// supabase/migrations/20270303090000_review_risk_of_bias.sql: one test per row level security policy, and the checks.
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
const ins = "insert into public.review_rob_assessments (study_id, reference_id, tool, outcome, answers, assessed_by, updated_by) values ($1, $2, $3, $4, $5, $6, $6) returning id";

describe("review_rob_assessments", () => {
  it("owners and editors assess as themselves; members read; others cannot", async () => {
    const { owner, study, editor, reviewer, stranger, ref } = await setup();
    const r = await ref();
    expect(await fails(h.asWrite(reviewer.id, ins, [study, r, "rob2", "", "{}", reviewer.id]))).toMatch(/row-level security/);
    expect(await fails(h.asWrite(editor.id, "insert into public.review_rob_assessments (study_id, reference_id, tool, updated_by) values ($1, $2, 'rob2', $3) returning id", [study, r, owner.id]))).toMatch(/row-level security/);
    expect((await h.asWrite(editor.id, ins, [study, r, "rob2", "", '{"d1":{"level":"low","support":""}}', editor.id])).length).toBe(1);
    expect((await h.as(reviewer.id, "select id from public.review_rob_assessments where study_id = $1", [study])).length).toBe(1);
    expect((await h.as(stranger.id, "select id from public.review_rob_assessments where study_id = $1", [study])).length).toBe(0);
    const check = "update public.review_rob_assessments set checked_by = $2, checked_at = now(), updated_by = $2 where study_id = $1 returning id";
    expect((await h.asWrite(reviewer.id, check, [study, reviewer.id])).length).toBe(0);
    expect((await h.asWrite(owner.id, check, [study, owner.id])).length).toBe(1);
    expect((await h.asWrite(reviewer.id, "delete from public.review_rob_assessments where study_id = $1 returning id", [study])).length).toBe(0);
    expect((await h.asWrite(owner.id, "delete from public.review_rob_assessments where study_id = $1 returning id", [study])).length).toBe(1);
  });
  it("knows the tools, allows one assessment per study, tool and outcome, and goes with its reference", async () => {
    const { owner, study, ref } = await setup();
    const r = await ref();
    expect(await fails(db.pool.query(ins, [study, r, "jadad", "", "{}", owner.id]))).toMatch(/check constraint/);
    await db.pool.query(ins, [study, r, "rob2", "VA at 12 months", "{}", owner.id]);
    await db.pool.query(ins, [study, r, "rob2", "Adverse events", "{}", owner.id]);
    await db.pool.query(ins, [study, r, "quadas2", "", "{}", owner.id]);
    expect(await fails(db.pool.query(ins, [study, r, "rob2", "Adverse events", "{}", owner.id]))).toMatch(/duplicate key/);
    expect(await fails(db.pool.query(ins, [study, await ref(), "nos_cohort", "", "[]", owner.id]))).toMatch(/check constraint/);
    expect(await fails(db.pool.query("update public.review_rob_assessments set checked_at = now() where reference_id = $1", [r]))).toMatch(/review_rob_assessments_checked/);
    const other = await h.project((await h.person("O")).id, "Other");
    expect(await fails(db.pool.query(ins, [study, await ref(other), "rob2", "", "{}", owner.id]))).toMatch(/foreign key/);
    await db.pool.query("delete from public.study_references where id = $1", [r]);
    expect((await db.pool.query("select id from public.review_rob_assessments where reference_id = $1", [r])).rows.length).toBe(0);
  });
});

describe("more appraisal tools (20270304090000_review_appraisal_tools.sql)", () => {
  it("accepts the JBI and CASP checklists and the cross-sectional Newcastle-Ottawa Scale", async () => {
    const { owner, study, ref } = await setup();
    for (const tool of ["nos_cross_sectional", "jbi_cross_sectional", "jbi_prevalence", "jbi_cohort", "jbi_case_control", "jbi_case_series", "jbi_qualitative", "casp_qualitative"]) {
      await db.pool.query(ins, [study, await ref(), tool, "", "{}", owner.id]);
    }
    expect(await fails(db.pool.query(ins, [study, await ref(), "jbi_rct", "", "{}", owner.id]))).toMatch(/check constraint/);
  });
});
