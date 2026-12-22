import { describe, expect, it, vi } from "vitest";
import { markIfTest } from "../test-mark";

function fakeDb(fail = false) {
  const eq = vi.fn(async () => { if (fail) throw new Error("column is_test does not exist"); return { error: null }; });
  const update = vi.fn(() => ({ eq }));
  const from = vi.fn(() => ({ update }));
  return { db: { from }, from, update, eq };
}

describe("markIfTest", () => {
  it("marks the payment when the provider runs on test keys", async () => {
    const f = fakeDb();
    expect(await markIfTest(f.db, "tx-1", "test")).toBe(true);
    expect(f.from).toHaveBeenCalledWith("payments");
    expect(f.update).toHaveBeenCalledWith({ is_test: true });
    expect(f.eq).toHaveBeenCalledWith("tx_ref", "tx-1");
  });

  it("leaves live payments alone", async () => {
    const f = fakeDb();
    expect(await markIfTest(f.db, "tx-1", "live")).toBe(false);
    expect(await markIfTest(f.db, "tx-1", "off")).toBe(false);
    expect(f.from).not.toHaveBeenCalled();
  });

  it("never throws, even before the migration adds the column", async () => {
    expect(await markIfTest(fakeDb(true).db, "tx-1", "test")).toBe(false);
    expect(await markIfTest({}, "tx-1", "test")).toBe(false);
  });
});
