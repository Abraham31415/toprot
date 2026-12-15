import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { estimateInputTokens, worstCaseMicroUsd } from "../cost";
import type { ModelPrice } from "../types";

// Integration test for supabase/migrations/20261225090000_ai_output_caps.sql on an isolated scratch Postgres (never Supabase or production).
const SERVER_URL = process.env.TEST_PG_URL ?? "postgres://postgres@localhost:5544";
const DB_NAME = "toprot_ai_output_caps_test";
const MIGRATIONS = path.resolve(__dirname, "../../../../../supabase/migrations");
const SHIM = path.resolve(__dirname, "fixtures/supabase-shim.sql");
const FILE = "20261225090000_ai_output_caps.sql";
const CAPS: Record<string, number> = {
  pdf_qa: 8000, pdf_compare: 12000, data_analyst: 6000, protocol_review: 10000, assistant_light: 6000, assistant_standard: 12000, assistant_deep: 16000,
};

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

const features = async () => (await pool.query("select feature_key, model_chain, max_output_tokens, max_input_chars, max_op_cost_micro_usd from ai_features where feature_key = any ($1)", [Object.keys(CAPS)])).rows;

describe("AI output caps migration", () => {
  it("raises the output cap of each older feature", async () => {
    const rows = await features();
    expect(rows).toHaveLength(Object.keys(CAPS).length);
    for (const r of rows) expect(r.max_output_tokens).toBe(CAPS[r.feature_key]);
  });

  it("keeps every model in each chain affordable on the largest allowed input, so no fallback is lost", async () => {
    for (const f of await features()) {
      const prices = (await pool.query("select * from ai_model_pricing where model_id = any ($1) and active", [f.model_chain])).rows as ModelPrice[];
      expect(prices).toHaveLength(f.model_chain.length);
      for (const p of prices) {
        const tokens = Math.min(estimateInputTokens(f.max_input_chars), p.max_input_tokens);
        expect(worstCaseMicroUsd(p, tokens, f.max_output_tokens), `${f.feature_key} / ${p.model_id}`).toBeLessThanOrEqual(Number(f.max_op_cost_micro_usd));
      }
    }
  });

  it("can run twice, and never lowers a value an administrator raised", async () => {
    await pool.query("update ai_features set max_output_tokens = 20000, max_op_cost_micro_usd = 900000 where feature_key = 'pdf_qa'");
    const sql = readFileSync(path.join(MIGRATIONS, FILE), "utf8");
    await pool.query(sql);
    await pool.query(sql);
    const rows = await features();
    const qa = rows.find((r) => r.feature_key === "pdf_qa")!;
    expect(qa).toMatchObject({ max_output_tokens: 20000 });
    expect(Number(qa.max_op_cost_micro_usd)).toBe(900000);
    for (const r of rows.filter((x) => x.feature_key !== "pdf_qa")) expect(r.max_output_tokens).toBe(CAPS[r.feature_key]);
  });
});
