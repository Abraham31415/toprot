/* eslint-disable @typescript-eslint/no-explicit-any -- rows from pg are untyped */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";
import { REFERENCE_SOURCES } from "../sources";

let db: AdminDb;
const h = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 180_000);
afterAll(async () => { await db.close(); });
const fails = async (p: Promise<unknown>) => { try { await p; return ""; } catch (e) { return (e as Error).message; } };
const q = async (sql: string, params: unknown[] = []) => (await db.pool.query(sql, params)).rows as any[];

describe("study_references_source_check", () => {
  it("accepts every source ToProt saves, including Europe PMC, Semantic Scholar and ClinicalTrials.gov, and nothing else", async () => {
    const owner = await h.person("Owner");
    const study = await h.project(owner.id, "ROP in Kawempe");
    for (const s of REFERENCE_SOURCES) {
      await q("insert into study_references (study_id, identifier_type, title, source) values ($1, 'manual', $2, $3)", [study, `From ${s}`, s]);
    }
    expect((await q("select count(*)::int as n from study_references where study_id = $1", [study]))[0].n).toBe(REFERENCE_SOURCES.length);
    expect(await fails(q("insert into study_references (study_id, identifier_type, title, source) values ($1, 'manual', 'Bad', 'all')", [study]))).toMatch(/study_references_source_check/);
  });
  it("can be run twice", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270322090000_reference_source_clinicaltrials.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
  });
});
