import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import type { PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Integration test for supabase/migrations/20261223090000_writing_ai.sql, 20261224090000_writing_complete.sql , 20261231120000_writing_ideas_and_reporting.sql and 20270314090000_journal_fit_review.sql on an isolated scratch Postgres (never Supabase or production).
const SERVER_URL = process.env.TEST_PG_URL ?? "postgres://postgres@localhost:5544";
const DB_NAME = "toprot_writing_ai_test";
const MIGRATIONS = path.resolve(__dirname, "../../../../../supabase/migrations");
const SHIM = path.resolve(__dirname, "../../ai/__tests__/fixtures/supabase-shim.sql");
const WRITING = ["writing_rewrite", "writing_review", "writing_support", "writing_consistency", "writing_draft", "writing_complete", "writing_ideas", "writing_reporting", "writing_journal_fit"];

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

async function newUser() {
  const id = randomUUID();
  await pool.query("insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)", [id, `${id}@t.local`, JSON.stringify({ role: "student", full_name: "T" })]);
  return id;
}
async function asUser<T>(userId: string, fn: (c: PoolClient) => Promise<T>) {
  const c = await pool.connect();
  try {
    await c.query("set role authenticated");
    await c.query("select set_config('request.jwt.claim.sub', $1, false)", [userId]);
    return await fn(c);
  } finally {
    await c.query("reset role");
    await c.query("select set_config('request.jwt.claim.sub', '', false)");
    c.release();
  }
}
const upsert = (c: PoolClient, study: string, user: string, allowed: boolean) =>
  c.query("insert into study_ai_settings (study_id, drafting_allowed, updated_by) values ($1, $2, $3) on conflict (study_id) do update set drafting_allowed = excluded.drafting_allowed, updated_by = excluded.updated_by, updated_at = now()", [study, allowed, user]);

describe("writing AI migration", () => {
  it("adds the metered writing tools with bounded limits", async () => {
    const r = (await pool.query("select feature_key, model_chain, max_iterations, max_tool_calls, enabled from ai_features where feature_key like 'writing_%' and feature_key not like '%_deep' order by feature_key")).rows;
    expect(r.map((x) => x.feature_key).sort()).toEqual([...WRITING].sort());
    for (const f of r) {
      expect(f).toMatchObject({ max_iterations: 1, max_tool_calls: 0, enabled: true });
      // Every model in a chain has a price row, so ai_reserve can charge for it.
      const priced = (await pool.query("select count(*)::int as n from ai_model_pricing where model_id = any ($1) and active", [f.model_chain])).rows[0].n;
      expect(priced).toBe(f.model_chain.length);
    }
  });

  it("gives the writing tools to paid plans only", async () => {
    const plans = (await pool.query("select plan_key, is_paid, ai_features from plans")).rows;
    for (const p of plans) for (const f of WRITING) expect(p.ai_features.includes(f)).toBe(p.is_paid);
  });

  it("can run twice without duplicating anything", async () => {
    for (const f of ["20261223090000_writing_ai.sql", "20261224090000_writing_complete.sql", "20261231120000_writing_ideas_and_reporting.sql"]) await pool.query(readFileSync(path.join(MIGRATIONS, f), "utf8"));
    const plans = (await pool.query("select ai_features from plans where is_paid")).rows;
    for (const p of plans) for (const k of ["writing_draft", "writing_complete"]) expect(p.ai_features.filter((f: string) => f === k)).toHaveLength(1);
  });

  it("lets the owner and a supervisor switch drafting, and nobody else", async () => {
    const owner = await newUser(), editor = await newUser(), supervisor = await newUser(), stranger = await newUser();
    const study = (await pool.query("insert into studies (owner_id, title) values ($1, 'S') returning id", [owner])).rows[0].id as string;
    // Editors and supervisors are active only under a paid owner plan.
    await pool.query(
      `insert into ai_subscriptions (user_id, plan, status, current_period_start, current_period_end, provider, provider_subscription_id)
       values ($1, 'pro', 'active', now() - interval '1 day', now() + interval '20 days', 'dodo', $2)`, [owner, `sub_${owner.slice(0, 8)}`]);
    await pool.query("insert into project_memberships (study_id, user_id, role) values ($1, $2, 'editor'), ($1, $3, 'reviewer')", [study, editor, supervisor]);
    expect((await asUser(editor, (c) => c.query("select study_role($1) as r", [study]))).rows[0].r).toBe("editor");
    expect((await asUser(supervisor, (c) => c.query("select study_role($1) as r", [study]))).rows[0].r).toBe("reviewer");

    await expect(asUser(editor, (c) => upsert(c, study, editor, false))).rejects.toThrow(/row-level security/);
    await expect(asUser(stranger, (c) => upsert(c, study, stranger, false))).rejects.toThrow(/row-level security/);
    await asUser(owner, (c) => upsert(c, study, owner, false));
    expect((await asUser(editor, (c) => c.query("select drafting_allowed from study_ai_settings where study_id = $1", [study]))).rows).toEqual([{ drafting_allowed: false }]);
    expect((await asUser(stranger, (c) => c.query("select 1 from study_ai_settings where study_id = $1", [study]))).rowCount).toBe(0);
    await asUser(supervisor, (c) => upsert(c, study, supervisor, true));
    expect((await pool.query("select drafting_allowed, updated_by from study_ai_settings where study_id = $1", [study])).rows[0]).toEqual({ drafting_allowed: true, updated_by: supervisor });
    // The editor cannot change it by updating directly either, nor record someone else as the person who changed it.
    expect((await asUser(editor, (c) => c.query("update study_ai_settings set drafting_allowed = false where study_id = $1", [study]))).rowCount).toBe(0);
    await expect(asUser(supervisor, (c) => upsert(c, study, owner, false))).rejects.toThrow(/row-level security/);
  });
});
