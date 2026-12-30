import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";
import { estimateInputTokens, worstCaseMicroUsd } from "@/lib/ai/cost";
import type { ModelPrice } from "@/lib/ai/types";

// supabase/migrations/20270329090000_evidence_columns_and_fill_all.sql on an isolated scratch Postgres.
let db: AdminDb;
const h = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 180_000);
afterAll(async () => { await db.close(); });

const fails = async (p: Promise<unknown>) => { try { await p; return ""; } catch (e) { return (e as Error).message; } };
const addSql = "insert into public.study_evidence_columns (study_id, key, label, created_by) values ($1, $2, $3, $4) returning key";
const key = (n: number) => `c_${String(n).padStart(8, "0")}`;
const sugSql = "insert into public.study_evidence_suggestions (row_id, study_id, column_key, state, source, value, quote, created_by) values ($1, $2, $3, 'suggested', 'abstract', 'v', 'q', $4) returning row_id";

async function setup(plan: "pro" | "free") {
  const owner = plan === "pro" ? await h.person("Owner", "pro") : await h.person("Owner");
  const study = await h.project(owner.id);
  const row = async (s = study, by = owner.id, cells: object = {}) => {
    const ref = (await db.pool.query("insert into public.study_references (study_id, identifier_type, title) values ($1, 'manual', 'A paper') returning id", [s])).rows[0].id;
    return (await db.pool.query("insert into public.study_evidence (study_id, reference_id, cells, updated_by) values ($1, $2, $3, $4) returning id", [s, ref, cells, by])).rows[0].id as string;
  };
  return { owner, study, row };
}

describe("a project's own evidence columns", () => {
  it("can be added on a paid plan and not on the free plan", async () => {
    const paid = await setup("pro"), free = await setup("free");
    expect(await h.asWrite(paid.owner.id, addSql, [paid.study, key(1), "Response rate", paid.owner.id])).toHaveLength(1);
    expect(await fails(h.asWrite(free.owner.id, addSql, [free.study, key(1), "Response rate", free.owner.id]))).toMatch(/plan_required/);
    expect((await h.as(paid.owner.id, "select public.evidence_tools_allowed($1) as ok", [paid.study]))[0].ok).toBe(true);
    expect((await h.as(free.owner.id, "select public.evidence_tools_allowed($1) as ok", [free.study]))[0].ok).toBe(false);
    expect((await h.as(paid.owner.id, "select public.evidence_tools_allowed($1) as ok", [free.study]))[0].ok).toBe(false);
  });

  it("stay readable, editable and removable after the plan ends", async () => {
    const { owner, study } = await setup("free");
    await db.pool.query("insert into public.study_evidence_columns (study_id, key, label) values ($1, $2, 'Old')", [study, key(1)]);
    expect(await h.as(owner.id, "select key from public.study_evidence_columns where study_id = $1", [study])).toHaveLength(1);
    expect(await h.asWrite(owner.id, "update public.study_evidence_columns set label = 'New' where study_id = $1 returning label", [study])).toEqual([{ label: "New" }]);
    expect(await h.asWrite(owner.id, "delete from public.study_evidence_columns where study_id = $1 returning key", [study])).toHaveLength(1);
  });

  it("are limited to ten, with no repeated names and no changed keys", async () => {
    const { owner, study } = await setup("pro");
    for (let i = 0; i < 10; i++) await h.asWrite(owner.id, addSql, [study, key(i), `Column ${i}`, owner.id]);
    expect(await fails(h.asWrite(owner.id, addSql, [study, key(99), "One more", owner.id]))).toMatch(/too_many_columns/);
    expect(await fails(h.asWrite(owner.id, "update public.study_evidence_columns set label = 'column 2' where study_id = $1 and key = $2", [study, key(1)]))).toMatch(/duplicate key/);
    expect(await fails(h.asWrite(owner.id, "update public.study_evidence_columns set key = 'c_zzzzzzzz' where study_id = $1 and key = $2", [study, key(1)]))).toMatch(/permission denied/);
  });

  it("can be changed by owners and editors only", async () => {
    const { owner, study } = await setup("pro");
    const viewer = await h.person("Viewer", "pro"); await h.join(owner.id, study, viewer, "viewer");
    const stranger = await h.person("Stranger", "pro");
    await h.asWrite(owner.id, addSql, [study, key(1), "A", owner.id]);
    expect(await fails(h.asWrite(viewer.id, addSql, [study, key(2), "B", viewer.id]))).toMatch(/row-level security/);
    expect(await h.as(viewer.id, "select key from public.study_evidence_columns where study_id = $1", [study])).toHaveLength(1);
    expect(await h.as(stranger.id, "select key from public.study_evidence_columns where study_id = $1", [study])).toHaveLength(0);
    expect(await h.asWrite(viewer.id, "delete from public.study_evidence_columns where study_id = $1 returning key", [study])).toHaveLength(0);
  });

  it("take their notes and suggestions with them when removed, and leave the rest", async () => {
    const { owner, study, row } = await setup("pro");
    await h.asWrite(owner.id, addSql, [study, key(1), "A", owner.id]);
    const id = await row(study, owner.id, { design: "Cohort", [key(1)]: "82%" });
    await h.asWrite(owner.id, sugSql, [id, study, key(1), owner.id]);
    await h.asWrite(owner.id, sugSql, [id, study, "outcome", owner.id]);
    await h.asWrite(owner.id, "delete from public.study_evidence_columns where study_id = $1", [study]);
    expect((await db.pool.query("select cells from study_evidence where id = $1", [id])).rows[0].cells).toEqual({ design: "Cohort" });
    expect((await db.pool.query("select column_key from study_evidence_suggestions where row_id = $1", [id])).rows).toEqual([{ column_key: "outcome" }]);
  });
});

describe("suggestions", () => {
  it("are written by editors, for rows of the same project, and go with their row", async () => {
    const a = await setup("pro"), b = await setup("pro");
    const ra = await a.row(), rb = await b.row();
    expect(await h.asWrite(a.owner.id, sugSql, [ra, a.study, "design", a.owner.id])).toHaveLength(1);
    expect(await fails(h.asWrite(a.owner.id, sugSql, [rb, a.study, "design", a.owner.id]))).toMatch(/row-level security/);
    expect(await h.as(b.owner.id, "select row_id from public.study_evidence_suggestions where study_id = $1", [a.study])).toHaveLength(0);
    expect(await fails(h.asWrite(a.owner.id, sugSql, [ra, a.study, "notes", a.owner.id]))).toMatch(/check constraint/);
    await db.pool.query("delete from study_evidence where id = $1", [ra]);
    expect((await db.pool.query("select 1 from study_evidence_suggestions where row_id = $1", [ra])).rows).toHaveLength(0);
  });
});

describe("the metered feature", () => {
  it("is one bounded call to one model, affordable at its worst, on paid plans only", async () => {
    const f = (await db.pool.query("select * from ai_features where feature_key = 'evidence_fill_abstracts'")).rows[0];
    expect(f).toMatchObject({ max_iterations: 1, max_tool_calls: 0, enabled: true, model_chain: ["claude-sonnet-5-5"] });
    const p = (await db.pool.query("select * from ai_model_pricing where model_id = 'claude-sonnet-5-5' and active")).rows[0] as ModelPrice;
    expect(worstCaseMicroUsd(p, Math.min(estimateInputTokens(f.max_input_chars), p.max_input_tokens), f.max_output_tokens)).toBeLessThanOrEqual(Number(f.max_op_cost_micro_usd));
    for (const plan of (await db.pool.query("select is_paid, ai_features from plans")).rows) expect(plan.ai_features.includes("evidence_fill_abstracts")).toBe(plan.is_paid);
  });
  it("can be run again without changing anything", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270329090000_evidence_columns_and_fill_all.sql"), "utf8");
    const before = (await db.pool.query("select count(*)::int as n from study_evidence_columns")).rows[0].n;
    await db.pool.query(sql); await db.pool.query(sql);
    expect((await db.pool.query("select count(*)::int as n from study_evidence_columns")).rows[0].n).toBe(before);
    for (const p of (await db.pool.query("select ai_features from plans where is_paid")).rows) expect(p.ai_features.filter((x: string) => x === "evidence_fill_abstracts")).toHaveLength(1);
  });
});
