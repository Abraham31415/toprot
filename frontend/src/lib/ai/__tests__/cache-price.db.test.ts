import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Integration test for supabase/migrations/20261226090000_sonnet_cache_read_price.sql on an isolated scratch Postgres (never Supabase or production).
const SERVER_URL = process.env.TEST_PG_URL ?? "postgres://postgres@localhost:5544";
const DB_NAME = "toprot_cache_price_test";
const MIGRATIONS = path.resolve(__dirname, "../../../../../supabase/migrations");
const SHIM = path.resolve(__dirname, "fixtures/supabase-shim.sql");
const FILE = "20261226090000_sonnet_cache_read_price.sql";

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

const price = async (model: string) => (await pool.query("select * from ai_model_pricing where model_id = $1", [model])).rows[0];

describe("Sonnet 5.5 cache-read price migration", () => {
  it("prices a Sonnet 5.5 cache read at $0.10 per million tokens and leaves its other prices alone", async () => {
    const p = await price("claude-sonnet-5-5");
    expect(Number(p.cache_read_micro_per_mtok)).toBe(100000);
    expect(Number(p.input_micro_per_mtok)).toBe(2000000);
    expect(Number(p.output_micro_per_mtok)).toBe(10000000);
    expect(Number(p.cache_write_5m_micro_per_mtok)).toBe(2500000);
    expect(p.cache_prices_verified).toBe(true);
  });

  it("charges a million cached tokens 10 cents in the database's own cost function", async () => {
    const r = await pool.query("select public.ai_cost_micro_usd('claude-sonnet-5-5', 0, 0, 1000000, 0, 0) as c");
    expect(Number(r.rows[0].c)).toBe(100000);
  });

  it("changes no other model, and can run twice", async () => {
    const before = (await pool.query("select model_id, cache_read_micro_per_mtok, updated_at from ai_model_pricing order by model_id")).rows;
    const sql = readFileSync(path.join(MIGRATIONS, FILE), "utf8");
    await pool.query(sql);
    await pool.query(sql);
    const after = (await pool.query("select model_id, cache_read_micro_per_mtok, updated_at from ai_model_pricing order by model_id")).rows;
    expect(after).toEqual(before);
    expect(Number((await price("claude-opus-5-5")).cache_read_micro_per_mtok)).toBe(200000);
  });
});
