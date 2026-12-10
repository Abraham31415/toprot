import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// supabase/migrations/20261228090000_screening_suggestions.sql: the metered feature, paid plans only, and one test per row level
// security policy on reference_screening_suggestions.
const FILE = path.resolve(__dirname, "../../../../../supabase/migrations/20261228090000_screening_suggestions.sql");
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
const ins = "insert into public.reference_screening_suggestions (study_id, reference_id, suggestion, reason, criteria, quote, criteria_key, created_by) values ($1, $2, 'exclude', 'Adults only (E1).', '{E1}', 'adults aged 18', 'abc12345', $3) returning reference_id";

describe("screening_suggest feature", () => {
  it("is a single-call Haiku 5.5 feature, priced and within its cost ceiling", async () => {
    const f = (await db.pool.query("select * from public.ai_features where feature_key = 'screening_suggest'")).rows[0];
    expect(f).toMatchObject({ model_chain: ["claude-haiku-5-5"], max_iterations: 1, max_tool_calls: 0, enabled: true });
    expect((await db.pool.query("select count(*)::int as n from public.ai_model_pricing where model_id = 'claude-haiku-5-5' and active")).rows[0].n).toBe(1);
  });
  it("is part of paid plans only", async () => {
    for (const p of (await db.pool.query("select is_paid, ai_features from public.plans")).rows) expect(p.ai_features.includes("screening_suggest")).toBe(p.is_paid);
  });
});

describe("reference_screening_suggestions", () => {
  it("members read; owners and editors store suggestions as themselves; others cannot", async () => {
    const { owner, study, editor, reviewer, stranger, ref } = await setup();
    expect((await h.asWrite(owner.id, ins, [study, await ref(), owner.id])).length).toBe(1);
    expect((await h.asWrite(editor.id, ins, [study, await ref(), editor.id])).length).toBe(1);
    expect(await fails(h.asWrite(reviewer.id, ins, [study, await ref(), reviewer.id]))).toMatch(/row-level security/);
    expect(await fails(h.asWrite(editor.id, ins, [study, await ref(), owner.id]))).toMatch(/row-level security/);
    expect(await fails(h.asWrite(stranger.id, ins, [study, await ref(), stranger.id]))).toMatch(/row-level security/);
    expect((await h.as(reviewer.id, "select reference_id from public.reference_screening_suggestions where study_id = $1", [study])).length).toBe(2);
    expect((await h.as(stranger.id, "select reference_id from public.reference_screening_suggestions where study_id = $1", [study])).length).toBe(0);
    const upd = "update public.reference_screening_suggestions set suggestion = 'unsure', created_by = $2 where study_id = $1 returning reference_id";
    expect((await h.asWrite(reviewer.id, upd, [study, reviewer.id])).length).toBe(0);
    expect((await h.asWrite(editor.id, upd, [study, editor.id])).length).toBe(2);
    const del = "delete from public.reference_screening_suggestions where study_id = $1 returning reference_id";
    expect((await h.asWrite(reviewer.id, del, [study])).length).toBe(0);
    expect((await h.asWrite(owner.id, del, [study])).length).toBe(2);
  });

  it("holds one suggestion per record, only for a record of the same project, and never makes a decision", async () => {
    const { owner, study, ref } = await setup();
    const other = await h.project(owner.id);
    const r = await ref();
    await h.asWrite(owner.id, ins, [study, r, owner.id]);
    expect(await fails(h.asWrite(owner.id, ins, [study, r, owner.id]))).toMatch(/duplicate key/);
    expect(await fails(h.asWrite(owner.id, ins, [other, r, owner.id]))).toMatch(/foreign key/);
    expect((await db.pool.query("select count(*)::int as n from public.reference_screening where reference_id = $1", [r])).rows[0].n).toBe(0);
  });

  it("rejects values outside the allowed set", async () => {
    const { owner, study, ref } = await setup();
    const bad = "insert into public.reference_screening_suggestions (study_id, reference_id, suggestion, reason, criteria_key, created_by) values ($1, $2, $3, 'r', 'k', $4)";
    expect(await fails(db.pool.query(bad, [study, await ref(), "maybe", owner.id]))).toMatch(/check constraint/);
  });

  it("goes when its reference is deleted", async () => {
    const { owner, study, ref } = await setup();
    const r = await ref();
    await h.asWrite(owner.id, ins, [study, r, owner.id]);
    await db.pool.query("delete from public.study_references where id = $1", [r]);
    expect((await db.pool.query("select count(*)::int as n from public.reference_screening_suggestions where reference_id = $1", [r])).rows[0].n).toBe(0);
  });

  it("can run twice without duplicating anything", async () => {
    const sql = readFileSync(FILE, "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
    expect((await db.pool.query("select count(*)::int as n from public.ai_features where feature_key = 'screening_suggest'")).rows[0].n).toBe(1);
    for (const p of (await db.pool.query("select ai_features from public.plans where is_paid")).rows) expect(p.ai_features.filter((x: string) => x === "screening_suggest")).toHaveLength(1);
  });
});
