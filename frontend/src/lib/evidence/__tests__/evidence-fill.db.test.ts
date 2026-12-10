import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { estimateInputTokens, worstCaseMicroUsd } from "@/lib/ai/cost";
import type { ModelPrice } from "@/lib/ai/types";

// Integration test for supabase/migrations/20261227090000_evidence_fill.sql on an isolated scratch Postgres (never Supabase or production).
const SERVER_URL = process.env.TEST_PG_URL ?? "postgres://postgres@localhost:5544";
const DB_NAME = "toprot_evidence_fill_test";
const MIGRATIONS = path.resolve(__dirname, "../../../../../supabase/migrations");
const SHIM = path.resolve(__dirname, "../../ai/__tests__/fixtures/supabase-shim.sql");
const FILE = "20261227090000_evidence_fill.sql";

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
const files = readdirSync(MIGRATIONS).sort();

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
  for (const f of files) await pool.query(readFileSync(path.join(MIGRATIONS, f), "utf8"));
});
afterAll(async () => { await pool?.end(); });

describe("evidence fill migration", () => {
  it("adds one bounded, single-call metered feature whose models are all priced and affordable", async () => {
    const f = (await pool.query("select * from ai_features where feature_key = 'evidence_fill'")).rows[0];
    expect(f).toMatchObject({ max_iterations: 1, max_tool_calls: 0, enabled: true, model_chain: ["claude-sonnet-5-5", "claude-haiku-5-5"] });
    const prices = (await pool.query("select * from ai_model_pricing where model_id = any ($1) and active", [f.model_chain])).rows as ModelPrice[];
    expect(prices).toHaveLength(2);
    for (const p of prices) {
      const tokens = Math.min(estimateInputTokens(f.max_input_chars), p.max_input_tokens);
      expect(worstCaseMicroUsd(p, tokens, f.max_output_tokens)).toBeLessThanOrEqual(Number(f.max_op_cost_micro_usd));
    }
  });

  it("is part of paid plans only", async () => {
    const plans = (await pool.query("select plan_key, is_paid, ai_features from plans")).rows;
    expect(plans.length).toBeGreaterThan(1);
    for (const p of plans) expect(p.ai_features.includes("evidence_fill")).toBe(p.is_paid);
  });

  it("can run twice without duplicating anything", async () => {
    const sql = readFileSync(path.join(MIGRATIONS, FILE), "utf8");
    await pool.query(sql);
    await pool.query(sql);
    expect((await pool.query("select count(*)::int as n from ai_features where feature_key = 'evidence_fill'")).rows[0].n).toBe(1);
    for (const p of (await pool.query("select ai_features from plans where is_paid")).rows) {
      expect(p.ai_features.filter((x: string) => x === "evidence_fill")).toHaveLength(1);
    }
  });
});
