import { describe, expect, it } from "vitest";
import { imputeChained, rubin } from "../engine/mice";
import { mulberry32 } from "../engine/resample";
import { runAnalysis } from "../engine/run";
import { isMissing, type Dataset } from "../types";

/** A dataset with y = 2 + 3x + noise, z correlated with x, and y missing more often when z is high (missing at random given z). */
function simulate(n = 400, seed = 7): Dataset {
  const r = mulberry32(seed);
  const norm = () => { let u = 0; while (!u) u = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r()); };
  const x: number[] = [], y: (number | null)[] = [], zz: number[] = [], g: string[] = [], b: (number | null)[] = [];
  for (let i = 0; i < n; i++) {
    const xi = norm(), zi = xi + 0.5 * norm();
    const yi = 2 + 3 * xi + norm();
    x.push(xi); zz.push(zi);
    y.push(r() < (zi > 0.5 ? 0.5 : 0.1) ? null : yi);
    g.push(r() < 0.5 ? "A" : "B");
    b.push(r() < 0.15 ? null : yi > 2 ? 1 : 0);
  }
  return {
    variables: [
      { name: "x", type: "numeric", measure: "scale", role: "none" }, { name: "z", type: "numeric", measure: "scale", role: "none" },
      { name: "y", type: "numeric", measure: "scale", role: "none" }, { name: "g", type: "string", measure: "nominal", role: "none" },
      { name: "b", type: "numeric", measure: "nominal", role: "none" },
    ],
    columns: [x, zz, y, g, b],
  };
}

describe("rubin", () => {
  it("pools as mice::pool does", () => {
    const q = rubin([1, 2, 3], [1, 1, 1], Infinity);
    expect(q.est).toBe(2);
    expect(q.se).toBeCloseTo(Math.sqrt(1 + (4 / 3)), 10);
    // lambda = (4/3) / (7/3) = 4/7; df = (m - 1) / lambda^2
    expect(q.df).toBeCloseTo(2 / (4 / 7) ** 2, 8);
    expect(q.riv).toBeCloseTo(4 / 3, 10);
    // Identical estimates add no between-imputation variance.
    const same = rubin([5, 5, 5, 5], [0.25, 0.25, 0.25, 0.25], 100);
    expect(same.se).toBeCloseTo(0.5, 10);
    expect(same.fmi).toBeLessThan(0.03);
  });
  it("needs two imputations", () => { expect(() => rubin([1], [1], 10)).toThrow(); });
});

describe("imputeChained", () => {
  const d = simulate();
  it("fills every gap, keeps observed values and is reproducible", () => {
    const a = imputeChained(d, ["x", "z", "y", "g", "b"], { m: 3, iterations: 5, seed: 1 });
    const b = imputeChained(d, ["x", "z", "y", "g", "b"], { m: 3, iterations: 5, seed: 1 });
    expect(a.datasets.map((x) => x.columns)).toEqual(b.datasets.map((x) => x.columns));
    expect(a.methods).toEqual({ y: "pmm", b: "logreg" });
    const observedY = new Set(d.columns[2].filter((c) => c !== null));
    for (const ds of a.datasets) {
      ds.columns.forEach((col, j) => col.forEach((c) => expect(isMissing(ds.variables[j], c)).toBe(false)));
      d.columns[2].forEach((c, i) => { if (c !== null) expect(ds.columns[2][i]).toBe(c); else expect(observedY.has(ds.columns[2][i] as number)).toBe(true); });
      expect(new Set(ds.columns[4])).toEqual(new Set([0, 1]));
    }
    expect(imputeChained(d, ["x", "z", "y"], { m: 2, iterations: 5, seed: 2 }).datasets[0].columns[2]).not.toEqual(a.datasets[0].columns[2]);
  });
  it("refuses a variable with nothing observed or too many categories", () => {
    const bad: Dataset = { variables: [{ name: "a", type: "numeric", measure: "scale", role: "none" }, { name: "t", type: "string", measure: "nominal", role: "none" }], columns: [[null, null, null], ["1", "2", "3"]] };
    expect(() => imputeChained(bad, ["a"], { m: 2, iterations: 1, seed: 1 })).toThrow(/no observed values/);
    const many: Dataset = { variables: [{ name: "t", type: "string", measure: "nominal", role: "none" }], columns: [Array.from({ length: 30 }, (_, i) => (i === 0 ? null : `c${i}`))] };
    expect(() => imputeChained(many, ["t"], { m: 2, iterations: 1, seed: 1 })).toThrow(/up to 20/);
  });
});

describe("multiple_imputation analysis", () => {
  const d = simulate();
  it("recovers the slope under missing at random and reports the complete-case result beside it", () => {
    const { result } = runAnalysis("multiple_imputation", { analysis: "linear_regression", outcome: "y", predictors: ["x"], auxiliary: ["z"], m: 10, iterations: 5, seed: 3 }, d);
    const t = result.tables[0];
    const slope = t.rows.find((r) => r[0] === "x")!;
    expect(slope[1] as number).toBeGreaterThan(2.7);
    expect(slope[1] as number).toBeLessThan(3.3);
    expect((slope[2] as number) < 3 && (slope[3] as number) > 3).toBe(true);
    expect(slope[5] as number).toBeGreaterThanOrEqual(0);
    expect(slope[6]).not.toBeNull();
    expect(result.methodsText).toMatch(/Rubin's rules/);
    expect(result.tables[1].rows.find((r) => r[0] === "y")![3]).toBe("predictive mean matching");
  });
  it("pools odds ratios, a proportion and a mean", () => {
    const lr = runAnalysis("multiple_imputation", { analysis: "logistic_regression", outcome: "b", predictors: ["x", "g"], m: 5, iterations: 3, seed: 4 }, d).result.tables[0];
    expect(lr.columns[1]).toBe("Odds ratio");
    expect(lr.rows.find((r) => r[0] === "x")![1] as number).toBeGreaterThan(1);
    const pr = runAnalysis("multiple_imputation", { analysis: "proportion", outcome: "b", event: "1", auxiliary: ["x"], m: 5, iterations: 3, seed: 4 }, d).result.tables[0];
    const pv = pr.rows[0][1] as number;
    expect(pv > 0 && pv < 1).toBe(true);
    const mean = runAnalysis("multiple_imputation", { analysis: "mean", outcome: "y", auxiliary: ["z", "x"], m: 5, iterations: 3, seed: 4 }, d).result.tables[0];
    expect(mean.rows[0][1] as number).toBeGreaterThan(1.5);
  });
  it("says so when nothing is missing", () => {
    expect(() => runAnalysis("multiple_imputation", { analysis: "linear_regression", outcome: "z", predictors: ["x"], m: 2, iterations: 1, seed: 1 }, d)).toThrow(/nothing to impute/);
  });
});

describe("multiple imputation export and prefill", () => {
  it("writes a Python script with the same settings", async () => {
    const { pythonScript } = await import("../export");
    const py = pythonScript({ datasetName: "d", versionNo: 1, checksum: "x", csvName: "d.csv", method: "multiple_imputation", params: { analysis: "logistic_regression", outcome: "b", event: "1", predictors: ["x"], auxiliary: ["z"], m: 7, iterations: 4, seed: 9 } });
    expect(py).toContain("m = 7, 4 iterations, seed 9");
    expect(py).toContain("MICE(");
    expect(py).toContain('init_kwds={"family": sm.families.Binomial()}');
    expect(py).toContain('"_event", "x", "z"');
  });
  it("is filled in from the protocol's outcome, exposure and covariates", async () => {
    const { rolePrefill } = await import("../protocol-vars");
    expect(rolePrefill("multiple_imputation", { outcome: "y", exposures: ["x"], covariates: ["z"] })).toMatchObject({ outcome: "y", predictors: ["x", "z"] });
  });
});
