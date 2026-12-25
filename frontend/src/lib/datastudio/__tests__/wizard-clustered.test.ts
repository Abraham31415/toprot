// Regression (data audit, Dec 2026): the test-selection guide still says GEE and mixed models are "not yet available" and offers no method for clustered data,
// although Data Studio now has both (engine registry ids "gee" and "mixed_linear").
import { describe, expect, it } from "vitest";
import { suggest } from "@/lib/datastudio/wizard";
import { METHODS } from "@/lib/datastudio/engine/registry";

describe("wizard: clustered or repeated data", () => {
  it("the registry has GEE and a linear mixed model", () => {
    const ids = METHODS.map((m) => m.id);
    expect(ids).toContain("gee");
    expect(ids).toContain("mixed_linear");
  });
  it("suggests a method that can be run, and does not call it unavailable", () => {
    const s = suggest({ objective: "compare", outcome: "continuous", groups: 2, clustered: true });
    expect(s[0].method).not.toBeNull();
    expect(s.flatMap((x) => x.caveats).join(" ")).not.toMatch(/not yet available/);
  });
});
