import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";

let db: AdminDb;
beforeAll(async () => { db = await AdminDb.create(); }, 180_000);
afterAll(async () => { await db.close(); });

describe("journal fit review migration", () => {
  it("adds both features on their own models, gives them to paid plans only, adds the saved-review column, and can be run twice", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270314090000_journal_fit_review.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
    const f = await db.pool.query("select feature_key, model_chain from public.ai_features where feature_key like 'writing_journal_fit%' order by 1");
    // One model each, so nothing can fall back to a cheaper one.
    expect(f.rows).toEqual([
      { feature_key: "writing_journal_fit", model_chain: ["claude-sonnet-5-5"] },
      { feature_key: "writing_journal_fit_deep", model_chain: ["claude-opus-5-5"] },
    ]);
    const plans = await db.pool.query("select is_paid, bool_and('writing_journal_fit' = any (ai_features) and 'writing_journal_fit_deep' = any (ai_features)) as has, bool_or('writing_journal_fit' = any (ai_features)) as any from public.plans group by is_paid");
    for (const r of plans.rows) expect(r.is_paid ? r.has : !r.any).toBe(true);
    const col = await db.pool.query("select data_type from information_schema.columns where table_name = 'manuscripts' and column_name = 'journal_fit_review'");
    expect(col.rows).toEqual([{ data_type: "jsonb" }]);
    const con = await db.pool.query("select count(*)::int as n from pg_constraint where conname = 'manuscripts_journal_fit_review_shape'");
    expect(con.rows[0].n).toBe(1);
  });
});
