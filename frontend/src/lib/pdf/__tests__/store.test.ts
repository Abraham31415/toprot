import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
const { cleanupAbandonedUploads } = await import("../store");

function fakeAdmin(names: string[], opts: { rpcError?: boolean; removeError?: boolean } = {}) {
  const removed: string[][] = [];
  const calls: Record<string, unknown>[] = [];
  const admin = {
    rpc: async (_fn: string, args: Record<string, unknown>) => { calls.push(args); return opts.rpcError ? { data: null, error: { message: "x" } } : { data: names.map((name) => ({ name })), error: null }; },
    storage: { from: () => ({ remove: async (b: string[]) => { removed.push(b); return opts.removeError ? { data: null, error: { message: "x" } } : { data: b.map((name) => ({ name })), error: null }; } }) },
  };
  return { admin: admin as never, removed, calls };
}

describe("cleanupAbandonedUploads", () => {
  it("deletes the listed files in batches of 100 and counts them", async () => {
    const names = Array.from({ length: 150 }, (_, i) => `u/${i}.pdf`);
    const f = fakeAdmin(names);
    expect(await cleanupAbandonedUploads(f.admin, { userId: "u" })).toBe(150);
    expect(f.removed.map((b) => b.length)).toEqual([100, 50]);
    expect(f.calls[0]).toEqual({ p_older_than: "15 minutes", p_user: "u", p_limit: 500 });
  });

  it("never asks for uploads younger than 5 minutes, and never throws", async () => {
    const f = fakeAdmin([]);
    await cleanupAbandonedUploads(f.admin, { olderThanMinutes: 0 });
    expect(f.calls[0]).toMatchObject({ p_older_than: "5 minutes", p_user: null });
    expect(await cleanupAbandonedUploads(fakeAdmin(["a"], { rpcError: true }).admin)).toBe(0);
    expect(await cleanupAbandonedUploads(fakeAdmin(["a"], { removeError: true }).admin)).toBe(0);
  });
});
