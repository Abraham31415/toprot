import { describe, expect, it } from "vitest";
import { jackknife, medianInPlace, median, mulberry32, bootstrapCi } from "../engine/resample";
import { fitWork, RESAMPLE_BUDGET } from "../engine/run-more";
import { runAnalysis } from "../engine/run";
import { cellsProblem, MAX_CELLS, type Dataset } from "../types";
import { parseFile } from "../parse";

const r = mulberry32(5);
const sample = (n: number, ties = false) => Array.from({ length: n }, () => (ties ? Math.round(r() * 8) : r() * 100));

describe("fast resampling gives the same numbers", () => {
  it("linear-time median equals the sorted median, odd and even, with ties", () => {
    for (const n of [1, 2, 3, 4, 7, 10, 51, 200]) for (const ties of [false, true]) {
      const x = sample(n, ties);
      expect(medianInPlace(Float64Array.from(x))).toBe(median(x));
    }
  });
  it("jackknife equals dropping each value in turn", () => {
    for (const n of [3, 4, 9, 30]) for (const ties of [false, true]) {
      const x = sample(n, ties);
      const naiveMedian = x.map((_, i) => median(x.filter((_, k) => k !== i)));
      jackknife(x, "median").forEach((v, i) => expect(v).toBe(naiveMedian[i]));
      const naiveMean = x.map((_, i) => { const o = x.filter((_, k) => k !== i); return o.reduce((s, v) => s + v, 0) / o.length; });
      jackknife(x, "mean").forEach((v, i) => expect(v).toBeCloseTo(naiveMean[i], 10));
    }
  });
  it("a large bootstrap of the median finishes quickly", () => {
    const x = sample(50000, true);
    const t = Date.now();
    const b = bootstrapCi(x, "median", 500, 3);
    expect(Date.now() - t).toBeLessThan(10000);
    expect(b.bca).not.toBeNull();
  });
});

describe("work budget", () => {
  it("keeps what was asked when it fits and lowers it when it does not", () => {
    expect(fitWork(2000, 1000, 1000)).toBe(2000);
    const lowered = fitWork(10000, 250000, 1000);
    expect(lowered * 250000).toBeLessThanOrEqual(RESAMPLE_BUDGET);
    expect(lowered % 100).toBe(0);
    expect(fitWork(10000, 1e9, 1000)).toBe(1000);
    expect(fitWork(500, 1e9, 1000)).toBe(500);
  });
  it("the runner says when it used fewer relabellings", () => {
    const n = 130000;
    const d: Dataset = { variables: [{ name: "y", type: "numeric", measure: "scale", role: "none" }, { name: "g", type: "string", measure: "nominal", role: "none" }], columns: [sample(n), Array.from({ length: n }, (_, i) => (i % 2 ? "a" : "b"))] };
    const res = runAnalysis("permutation_test", { outcome: "y", group: "g", permutations: 20000, seed: 1 }, d).result;
    expect(res.warnings.some((w) => /relabellings were used instead of 20,000/.test(w.text))).toBe(true);
    expect(res.tables[1].rows[0][3] as number).toBeLessThan(20000);
  }, 60000);
});

describe("cell limit", () => {
  it("names the shape and how many rows fit", () => {
    expect(cellsProblem(100000, 30)).toBeNull();
    expect(cellsProblem(250000, 13)).toMatch(/230,769 rows/);
    expect(MAX_CELLS).toBe(3_000_000);
  });
  it("is checked in the import preview", async () => {
    const header = Array.from({ length: 40 }, (_, j) => `v${j}`).join(",");
    const row = Array.from({ length: 40 }, () => "1").join(",");
    const text = [header, ...Array.from({ length: 80000 }, () => row)].join("\n");
    await expect(parseFile(new TextEncoder().encode(text), "big.csv", {}, { maxRows: 250000, maxColumns: 1000, maxBytes: 1e9 })).rejects.toThrow(/3,000,000 cells/);
  }, 60000);
});
