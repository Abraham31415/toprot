import { describe, expect, it } from "vitest";
import { closeRowFill, finishRowFill, markRowFillUsed, startRowFill, type RowFills } from "@/lib/evidence/fill-state";

type R = { n: number };

describe("evidence table per-row fill state", () => {
  it("Fill on one row marks only that row as reading", () => {
    const s = startRowFill<R>({}, "a");
    expect(s.a.busy).toBe(true);
    expect(s.b).toBeUndefined();
  });

  it("two rows can read at once and each keeps its own result", () => {
    let s: RowFills<R> = startRowFill<R>({}, "a");
    s = startRowFill(s, "b");
    s = finishRowFill(s, "b", { ok: true, result: { n: 2 } });
    expect(s.a.busy).toBe(true);
    expect(s.b).toMatchObject({ busy: false, result: { n: 2 } });
    s = finishRowFill(s, "a", { ok: false, error: "No PDF" });
    expect(s.a).toMatchObject({ busy: false, error: "No PDF" });
    expect(s.b.result).toEqual({ n: 2 });
  });

  it("a result for a closed row is dropped and does not reopen it", () => {
    let s = startRowFill<R>({}, "a");
    s = closeRowFill(s, "a");
    s = finishRowFill(s, "a", { ok: true, result: { n: 1 } });
    expect(s.a).toBeUndefined();
  });

  it("Use marks the column on that row only", () => {
    let s = startRowFill<R>(startRowFill<R>({}, "a"), "b");
    s = markRowFillUsed(s, "a", "findings");
    expect([...s.a.used]).toEqual(["findings"]);
    expect(s.b.used.size).toBe(0);
  });

  it("closing one row leaves the others", () => {
    let s = startRowFill<R>(startRowFill<R>({}, "a"), "b");
    s = closeRowFill(s, "a");
    expect(Object.keys(s)).toEqual(["b"]);
  });
});
