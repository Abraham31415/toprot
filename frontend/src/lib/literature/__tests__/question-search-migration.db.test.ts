import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { estimateInputTokens, worstCaseMicroUsd } from "@/lib/ai/cost";
import type { ModelPrice } from "@/lib/ai/types";

// Integration test for supabase/migrations/20270326090000_literature_question_search.sql on an isolated scratch Postgres.
const SERVER_URL = process.env.TEST_PG_URL ?? "postgres://postgres@localhost:5544";
const DB_NAME = "toprot_lit_question_test";
const MIGRATIONS = path.resolve(__dirname, "../../../../../supabase/migrations");
const SHIM = path.resolve(__dirname, "../../ai/__tests__/fixtures/supabase-shim.sql");
const FILE = "20270326090000_literature_question_search.sql";
const STORAGE_SHIM = `
create schema if not exists storage;
create table storage.buckets (id text primary key, name text, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text, owner uuid, metadata jsonb, created_at timestamptz default now());
alter table storage.objects enable row level security;
create or replace function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
grant usage on schema storage to authenticated, anon;
grant select, insert, update, delete on storage.objects to authenticated;
grant select on storage.buckets to authenticated;
`;

let pool: Pool;

beforeAll(async () => {
  const admin = new Pool({ connectionString: `${SERVER_URL}/postgres`, max: 1 });
  await admin.query(`drop database if exists ${DB_NAME} with (force)`);
  await admin.query(`create database ${DB_NAME}`);
  await admin.end();
  pool = new Pool({ connectionString: `${SERVER_URL}/${DB_NAME}`, max: 5 });
  await pool.query(readFileSync(SHIM, "utf8"));
  await pool.query("create or replace function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$");
  await pool.query("alter table auth.users add column if not exists raw_user_meta_data jsonb");
  await pool.query(STORAGE_SHIM);
  for (const f of readdirSync(MIGRATIONS).sort()) await pool.query(readFileSync(path.join(MIGRATIONS, f), "utf8"));
});
afterAll(async () => { await pool?.end(); });

describe("plain-question search migration", () => {
  it("adds the feature on one model, with no cheaper model to fall back to", async () => {
    const { rows } = await pool.query("select model_chain, enabled from ai_features where feature_key = 'lit_query_builder'");
    expect(rows).toEqual([{ model_chain: ["claude-sonnet-5-5"], enabled: true }]);
  });

  it("runs on the largest allowed input without asking to confirm a larger cost", async () => {
    const f = (await pool.query("select max_input_chars, max_output_tokens, max_op_cost_micro_usd from ai_features where feature_key = 'lit_query_builder'")).rows[0];
    const p = (await pool.query("select * from ai_model_pricing where model_id = 'claude-sonnet-5-5' and active")).rows[0] as ModelPrice;
    expect(worstCaseMicroUsd(p, estimateInputTokens(f.max_input_chars), f.max_output_tokens)).toBeLessThanOrEqual(Number(f.max_op_cost_micro_usd));
  });

  it("is on every plan, and running it again changes nothing", async () => {
    const before = (await pool.query("select plan_key, ai_features from plans order by plan_key")).rows;
    for (const r of before) expect(r.ai_features.filter((x: string) => x === "lit_query_builder")).toHaveLength(1);
    await pool.query(readFileSync(path.join(MIGRATIONS, FILE), "utf8"));
    expect((await pool.query("select plan_key, ai_features from plans order by plan_key")).rows).toEqual(before);
  });
});
