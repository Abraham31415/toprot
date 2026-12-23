import { describe, expect, it } from "vitest";
import { sameJson } from "../same-json";

describe("sameJson", () => {
  it("ignores key order, as jsonb reorders keys", () => {
    expect(sameJson({ b: 1, a: { y: "2", x: null } }, { a: { x: null, y: "2" }, b: 1 })).toBe(true);
  });
  it("sees real changes", () => {
    expect(sameJson({ a: 1 }, { a: 2 })).toBe(false);
    expect(sameJson({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(sameJson([1, 2], [2, 1])).toBe(false);
    expect(sameJson({ a: [] }, { a: {} })).toBe(false);
    expect(sameJson(null, {})).toBe(false);
  });
});
