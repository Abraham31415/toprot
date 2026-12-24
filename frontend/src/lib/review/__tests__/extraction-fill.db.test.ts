import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { estimateInputTokens, worstCaseMicroUsd } from "@/lib/ai/cost";
import type { ModelPrice } from "@/lib/ai/types";

// Integration test for supabase/migrations/20270306090000_extraction_fill.sql on an isolated scratch Postgres (never Supabase or production).
const SERVER_URL = process.env.TEST_PG_URL ?? "postgres://postgres@localhost:5544";
const DB_NAME = "toprot_extraction_fill_test";
const MIGRATIONS = path.resolve(__dirname, "../../../../../supabase/migrations");
const SHIM = path.resolve(__dirname, "../../ai/__tests__/fixtures/supabase-shim.sql");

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

describe("extraction fill migration", () => {
  it("adds one bounded, single-call metered feature on one model, priced and affordable", async () => {
    const f = (await pool.query("select * from ai_features where feature_key = 'extraction_fill'")).rows[0];
    expect(f).toMatchObject({ max_iterations: 1, max_tool_calls: 0, enabled: true, model_chain: ["claude-sonnet-5-5"] });
    const prices = (await pool.query("select * from ai_model_pricing where model_id = any ($1) and active", [f.model_chain])).rows as ModelPrice[];
    expect(prices).toHaveLength(1);
    const tokens = Math.min(estimateInputTokens(f.max_input_chars), prices[0].max_input_tokens);
    expect(worstCaseMicroUsd(prices[0], tokens, f.max_output_tokens)).toBeLessThanOrEqual(Number(f.max_op_cost_micro_usd));
  });
  it("is part of paid plans only, and safe to run again", async () => {
    await pool.query(readFileSync(path.join(MIGRATIONS, "20270306090000_extraction_fill.sql"), "utf8"));
    const plans = (await pool.query("select plan_key, is_paid, ai_features from plans")).rows;
    expect(plans.length).toBeGreaterThan(1);
    for (const p of plans) {
      expect(p.ai_features.includes("extraction_fill")).toBe(p.is_paid);
      expect(p.ai_features.filter((x: string) => x === "extraction_fill").length).toBeLessThanOrEqual(1);
    }
  });
});
