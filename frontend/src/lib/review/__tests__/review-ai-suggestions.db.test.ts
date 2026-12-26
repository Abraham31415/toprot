/* eslint-disable @typescript-eslint/no-explicit-any -- rows from pg are untyped */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";
import { estimateInputTokens, worstCaseMicroUsd } from "@/lib/ai/cost";
import type { ModelPrice } from "@/lib/ai/types";

// supabase/migrations/20270323090000_review_ai_fulltext_rob.sql on a scratch Postgres.
const FILE = path.resolve(__dirname, "../../../../../supabase/migrations/20270323090000_review_ai_fulltext_rob.sql");
let db: AdminDb;
const h = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 180_000);
afterAll(async () => { await db.close(); });
const fails = async (p: Promise<unknown>) => { try { await p; return ""; } catch (e) { return (e as Error).message; } };
const q = async (sql: string, params: unknown[] = []) => (await db.pool.query(sql, params)).rows as any[];

describe("review AI help at full text and for risk of bias", () => {
  it("adds two single-call features, one model each, priced and affordable, on paid plans only", async () => {
    for (const [key, model] of [["screening_fulltext_suggest", "claude-sonnet-5-5"], ["rob_suggest", "claude-opus-5-5"]] as const) {
      const f = (await q("select * from ai_features where feature_key = $1", [key]))[0];
      expect(f).toMatchObject({ max_iterations: 1, max_tool_calls: 0, enabled: true, model_chain: [model] });
      const prices = (await q("select * from ai_model_pricing where model_id = any ($1) and active", [f.model_chain])) as ModelPrice[];
      expect(prices).toHaveLength(1);
      const tokens = Math.min(estimateInputTokens(f.max_input_chars), prices[0].max_input_tokens);
      expect(worstCaseMicroUsd(prices[0], tokens, f.max_output_tokens)).toBeLessThanOrEqual(Number(f.max_op_cost_micro_usd));
    }
    await db.pool.query(readFileSync(FILE, "utf8"));
    for (const p of await q("select is_paid, ai_features from plans")) {
      for (const key of ["screening_fulltext_suggest", "rob_suggest"]) {
        expect(p.ai_features.includes(key)).toBe(p.is_paid);
        expect(p.ai_features.filter((x: string) => x === key).length).toBeLessThanOrEqual(1);
      }
    }
  });

  it("keeps each person's suggestions to themselves, and lets only writers save them", async () => {
    const owner = await h.person("Owner", "pro");
    const second = await h.person("Second");
    const reader = await h.person("Reader");
    const study = await h.project(owner.id, "Spectacles review");
    await h.join(owner.id, study, second, "editor");
    await h.join(owner.id, study, reader, "reviewer");
    const ref = (await q("insert into study_references (study_id, identifier_type, title) values ($1, 'manual', 'A trial') returning id", [study]))[0].id;
    const save = (who: string, kind = "rob") => h.asWrite(who, "insert into review_ai_suggestions (study_id, reference_id, kind, tool, payload) values ($1, $2, $3, 'rob2', '{\"answers\":[]}')", [study, ref, kind]);
    await save(owner.id);
    await save(second.id);
    await save(owner.id, "full_text");
    expect(await fails(save(reader.id))).toMatch(/row-level security/);
    expect(await fails(save(owner.id))).toMatch(/duplicate key/);
    expect((await h.as(owner.id, "select kind from review_ai_suggestions where study_id = $1 order by kind", [study])).map((r: any) => r.kind)).toEqual(["full_text", "rob"]);
    expect(await h.as(second.id, "select created_by from review_ai_suggestions where study_id = $1", [study])).toEqual([{ created_by: second.id }]);
    expect(await h.as(reader.id, "select * from review_ai_suggestions where study_id = $1", [study])).toEqual([]);
    expect(await fails(h.asWrite(second.id, "insert into review_ai_suggestions (study_id, reference_id, kind, payload, created_by) values ($1, $2, 'rob', '{}', $3)", [study, ref, owner.id]))).toMatch(/row-level security|duplicate/);
    expect(await fails(q("insert into review_ai_suggestions (study_id, reference_id, kind, payload, created_by) values ($1, $2, 'other', '{}', $3)", [study, ref, owner.id]))).toMatch(/check/);
  });
});
