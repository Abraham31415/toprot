import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadCatalog } from "../catalog";

type Result = { data: unknown[] | null; error: { message: string; code?: string } | null; status: number };

const ROWS: Record<string, unknown[]> = {
  plans: [{ plan_key: "pro", name: "Toprot Pro", is_paid: true, monthly_credits: 2000, intro_credits: 0, max_projects: 25, active: true, sort: 1 }],
  credit_packs: [{ pack_key: "mini_500", name: "Mini", credits: 500, expiry_days: 365 }],
  billing_prices: [
    { kind: "plan", product_key: "pro", currency: "USD", amount: 7.99 },
    { kind: "pack", product_key: "mini_500", currency: "USD", amount: 2.99 },
  ],
};

/** A stand-in for the Supabase client whose reads of `failing` tables fail the first `failures` times. */
function fakeDb(failing: string[], failures: number, error: { message: string; code?: string } = { message: "fetch failed", code: "" }) {
  const calls: Record<string, number> = {};
  const db = {
    from(table: string) {
      calls[table] = (calls[table] ?? 0) + 1;
      const fail = failing.includes(table) && calls[table] <= failures;
      const result: Result = fail ? { data: null, error, status: 0 } : { data: ROWS[table], error: null, status: 200 };
      const builder = { select: () => builder, order: () => builder, eq: () => builder, then: (ok: (r: Result) => unknown) => Promise.resolve(result).then(ok) };
      return builder;
    },
  };
  return { db: db as unknown as SupabaseClient, calls };
}

describe("loadCatalog", () => {
  it("reads plans with their prices", async () => {
    const { db, calls } = fakeDb([], 0);
    const catalog = await loadCatalog(db);
    expect(catalog.plans[0].prices).toEqual([{ currency: "USD", amount: 7.99 }]);
    expect(catalog.plans[0].name).toBe("ToProt Pro"); // the row says "Toprot Pro"
    expect(catalog.packs[0].prices).toEqual([{ currency: "USD", amount: 2.99 }]);
    expect(calls.billing_prices).toBe(1);
  });

  it("tries once more when a read fails, and uses the second answer", async () => {
    const { db, calls } = fakeDb(["billing_prices"], 1);
    const catalog = await loadCatalog(db);
    expect(catalog.plans[0].prices).toEqual([{ currency: "USD", amount: 7.99 }]);
    expect(calls.billing_prices).toBe(2);
  });

  it("throws, naming the table, when the read fails twice; it never returns plans without prices", async () => {
    const { db, calls } = fakeDb(["billing_prices"], 2);
    await expect(loadCatalog(db)).rejects.toThrow(/billing_prices failed twice.*fetch failed/);
    expect(calls.billing_prices).toBe(2);
  });

  const skew = { message: "JWT issued at future", code: "PGRST303" };
  it("waits and tries again up to three more times when the database clock is behind (JWT issued at future)", async () => {
    const { db, calls } = fakeDb(["plans"], 3, skew);
    const catalog = await loadCatalog(db, { retryDelaysMs: [1, 1, 1] });
    expect(catalog.plans[0].key).toBe("pro");
    expect(calls.plans).toBe(4);
  });

  it("still throws if the clock error does not clear", async () => {
    const { db, calls } = fakeDb(["plans"], 9, skew);
    await expect(loadCatalog(db, { retryDelaysMs: [1, 1, 1] })).rejects.toThrow(/plans failed 4 times \(PGRST303\)/);
    expect(calls.plans).toBe(4);
  });
});
