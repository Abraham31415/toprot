import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Integration test for supabase/migrations/20261229090000_library_access.sql on an isolated scratch Postgres (never Supabase or production).
const SERVER_URL = process.env.TEST_PG_URL ?? "postgres://postgres@localhost:5544";
const DB_NAME = "toprot_library_access_test";
const MIGRATIONS = path.resolve(__dirname, "../../../../../supabase/migrations");
const SHIM = path.resolve(__dirname, "../../ai/__tests__/fixtures/supabase-shim.sql");
const FILE = "20261229090000_library_access.sql";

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
  for (const f of readdirSync(MIGRATIONS).filter((x) => x.endsWith(".sql")).sort()) await pool.query(readFileSync(path.join(MIGRATIONS, f), "utf8"));
});
afterAll(async () => { await pool?.end(); });

async function user(): Promise<string> {
  const id = randomUUID();
  await pool.query("insert into auth.users (id, email) values ($1, $2)", [id, `${id.slice(0, 8)}@test.local`]);
  await pool.query("insert into public.profiles (id, role, full_name) values ($1, 'student', 'Test user') on conflict (id) do nothing", [id]);
  return id;
}

/** Runs SQL as a signed-in user, in a transaction that is rolled back unless `keep`. */
async function as<T = Record<string, unknown>>(sub: string, sql: string, params: unknown[] = [], keep = false): Promise<T[]> {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query("set local role authenticated");
    await c.query("select set_config('request.jwt.claim.sub', $1, true)", [sub]);
    const r = await c.query(sql, params);
    await c.query(keep ? "commit" : "rollback");
    return r.rows as T[];
  } catch (e) {
    await c.query("rollback").catch(() => {});
    throw e;
  } finally { c.release(); }
}

describe("library access migration", () => {
  it("lets a user keep their own library link, and nobody else read or change it", async () => {
    const a = await user(), b = await user();
    await as(a, "insert into public.user_library_access (user_id, proxy_prefix) values ($1, 'https://proxy.example.edu/login?url=')", [a], true);
    expect(await as(a, "select proxy_prefix from public.user_library_access")).toEqual([{ proxy_prefix: "https://proxy.example.edu/login?url=" }]);
    expect(await as(b, "select proxy_prefix from public.user_library_access")).toEqual([]);
    await as(b, "update public.user_library_access set proxy_prefix = 'https://evil.example.com/?u=' where user_id = $1", [a], true);
    await as(b, "delete from public.user_library_access where user_id = $1", [a], true);
    expect((await pool.query("select proxy_prefix from public.user_library_access where user_id = $1", [a])).rows).toEqual([{ proxy_prefix: "https://proxy.example.edu/login?url=" }]);
    await expect(as(b, "insert into public.user_library_access (user_id, proxy_prefix) values ($1, 'https://x.example.org/?u=')", [a])).rejects.toThrow(/row-level security/);
  });

  it("accepts only an https address of reasonable length", async () => {
    const a = await user();
    for (const bad of ["http://proxy.example.edu/login?url=", "javascript:alert(1)", "https://x", `https://x.org/${"a".repeat(500)}`, "https://proxy example.edu/"]) {
      await expect(as(a, "insert into public.user_library_access (user_id, proxy_prefix) values ($1, $2)", [a, bad])).rejects.toThrow(/check constraint/);
    }
  });

  it("is not readable without signing in, and can run twice", async () => {
    const c = await pool.connect();
    try {
      await c.query("begin"); await c.query("set local role anon");
      await expect(c.query("select * from public.user_library_access")).rejects.toThrow(/permission denied/);
    } finally { await c.query("rollback").catch(() => {}); c.release(); }
    const sql = readFileSync(path.join(MIGRATIONS, FILE), "utf8");
    await pool.query(sql);
    await pool.query(sql);
  });
});
