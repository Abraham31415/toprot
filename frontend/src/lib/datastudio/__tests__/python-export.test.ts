import { describe, expect, it } from "vitest";
import { pythonScript } from "../export";
import { METHODS } from "../engine/registry";
import type { Variable } from "../types";

const base = { datasetName: "d", versionNo: 3, checksum: "abc", csvName: "d v3.csv" };
// Parameters that name every field a template may read, so each case can be written out.
const P: Record<string, unknown> = {
  variables: ["a", "b", "c"], variable: "a", by: "g", row: "a", col: "b", mu: 0, outcome: "y", group: "g", a: "a", b: "b", x: "x", y: "y", controls: ["z"],
  predictors: ["x"], event: "1", exposure: "e", exposed: "1", test: "t", testPositive: "1", reference: "r", diseased: "1", score: "s", time: "time", stratum: "st",
  factors: ["g"], family: "poisson", items: ["a", "b"], study: "study", input: "binary", measure: "OR", model: "DL", e1: "e1", n1: "n1", e2: "e2", n2: "n2",
  events: "ev", tests: ["t"], analysis: "linear_regression", statistic: "both", replicates: 2000, permutations: 10000, seed: 1,
};

describe("Python script", () => {
  it("has a template for every analysis", () => {
    for (const m of METHODS) expect(pythonScript({ ...base, method: m.id, params: P }), m.id).not.toMatch(/No Python template/);
  });
  it("treats missing-value codes as missing", () => {
    const vars: Variable[] = [
      { name: "age", type: "numeric", measure: "scale", role: "none", missingCodes: [99, -9] },
      { name: "smoke", type: "string", measure: "nominal", role: "none", missingCodes: ["97", "Not applicable"] },
      { name: "x", type: "numeric", measure: "scale", role: "none" },
    ];
    const py = pythonScript({ ...base, method: "describe", params: { variables: ["age"] }, variables: vars });
    expect(py).toContain('MISSING_CODES = {"age": [99, -9], "smoke": ["97", "Not applicable"]}');
    expect(py).toContain("df[col].mask(");
    expect(py.indexOf("MISSING_CODES")).toBeLessThan(py.indexOf("describe()"));
    expect(pythonScript({ ...base, method: "describe", params: { variables: ["x"] }, variables: [vars[2]] })).not.toContain("MISSING_CODES");
  });
  it("writes the methods Toprot uses", () => {
    const one = (m: string, p: Record<string, unknown> = {}) => pythonScript({ ...base, method: m, params: { ...P, ...p } });
    expect(one("roc", { lowerIsPositive: true })).toMatch(/x = -d\["s"\]/);
    expect(one("roc")).toContain("DeLong");
    expect(one("diagnostic")).toContain('method="wilson"');
    expect(one("mantel_haenszel")).toContain("StratifiedTable");
    expect(one("bland_altman")).toContain("np.sqrt(3 / n)");
    expect(one("meta_analysis", { model: "REML" })).toContain("metafor::rma");
    expect(one("meta_analysis", { measure: "RD" })).not.toContain("as a ratio");
    expect(one("meta_analysis", { model: "EE" })).toContain("tau2 = 0.0");
    expect(one("meta_analysis", { input: "continuous", measure: "SMD", m1: "m1", sd1: "s1", m2: "m2", sd2: "s2" })).toContain("Hedges' g");
  });
});
