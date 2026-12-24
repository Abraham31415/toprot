import { test } from "@playwright/test";

/**
 * The signed-in tests need a throwaway Supabase (the CI job starts one with every migration; see e2e/README.md).
 * They never run against the live database: the URL must be a local address, or they are skipped.
 */
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
export const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";

const isLocal = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(SUPABASE_URL);
export const hasTestDatabase = isLocal && !!ANON_KEY && !!SERVICE_KEY;
export const NO_DATABASE_REASON = "No local test Supabase: set NEXT_PUBLIC_SUPABASE_URL (127.0.0.1), NEXT_PUBLIC_SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY.";

/** Call at the top of a spec file whose tests need the test database. */
export function needsTestDatabase() {
  test.skip(!hasTestDatabase, NO_DATABASE_REASON);
}

/** Each screen size gets its own account, so the two runs never change each other's data. */
export const VIEWPORTS = ["phone", "laptop"] as const;
export type Viewport = (typeof VIEWPORTS)[number];
export const authFile = (v: Viewport) => `e2e/.auth/${v}.json`;
export const SEED_FILE = "e2e/.auth/seed.json";
export const TEST_PASSWORD = "E2e-test-pass-2026";

/** Unique per run, so a database that is reused between runs never trips over an earlier account. */
export const runId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
