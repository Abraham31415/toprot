import { describe, expect, it } from "vitest";
import { harmonicMean, invFreemanTukey, invLogit, metaAnalysis, proportionEffect } from "../engine/meta";
import { runAnalysis } from "../engine/run";
import { pythonScript } from "../export";
import type { Dataset } from "../types";

// Pooling of single proportions (prevalence). The transformations are metafor's escalc PLO and PFT and the back-transforms its
// transf.ilogit and transf.ipft.hm; the expected values here are worked from those formulas by hand, since R is not available to the
// test suite.

describe("proportion effects", () => {
  it("logit with its variance, and 0.5 added only at 0 or n cases", () => {
    expect(proportionEffect("PLO", 20, 100)).toEqual({ yi: Math.log(20 / 80), vi: 1 / 20 + 1 / 80 });
    expect(proportionEffect("PLO", 0, 50)).toEqual({ yi: Math.log(0.5 / 50.5), vi: 1 / 0.5 + 1 / 50.5 });
    expect(proportionEffect("PLO", 50, 50)).toEqual({ yi: Math.log(50.5 / 0.5), vi: 1 / 50.5 + 1 / 0.5 });
  });
  it("Freeman-Tukey double arcsine with variance 1 / (4n + 2)", () => {
    const e = proportionEffect("PFT", 5, 10);
    expect(e.yi).toBeCloseTo(Math.PI / 4, 12);
    expect(e.vi).toBeCloseTo(1 / 42, 12);
  });
  it("refuses impossible counts", () => {
    expect(() => proportionEffect("PLO", 11, 10)).toThrow(/cases and total/);
    expect(() => proportionEffect("PFT", 1.5, 10)).toThrow(/cases and total/);
    expect(() => proportionEffect("PLO", 0, 0)).toThrow(/cases and total/);
  });
});

describe("back-transforms", () => {
  it("inverts the logit", () => {
    expect(invLogit(Math.log(20 / 80))).toBeCloseTo(0.2, 12);
  });
  it("Miller's inversion gives 0.5 at pi/4, the bounds at 0 and n cases, and is close to x/n", () => {
    expect(invFreemanTukey(Math.PI / 4, 10)).toBeCloseTo(0.5, 12);
    expect(invFreemanTukey(proportionEffect("PFT", 0, 40).yi, 40)).toBe(0);
    expect(invFreemanTukey(proportionEffect("PFT", 40, 40).yi, 40)).toBe(1);
    for (const [x, n] of [[3, 100], [17, 120], [60, 200], [190, 200]]) expect(Math.abs(invFreemanTukey(proportionEffect("PFT", x, n).yi, n) - x / n)).toBeLessThan(0.005);
  });
  it("uses the harmonic mean of the sizes", () => {
    expect(harmonicMean([100, 200, 400])).toBeCloseTo(3 / (1 / 100 + 1 / 200 + 1 / 400), 12);
  });
});

const d: Dataset = {
  variables: [
    { name: "study", type: "string", measure: "nominal", role: "none" },
    { name: "cases", type: "numeric", measure: "scale", role: "none" },
    { name: "total", type: "numeric", measure: "scale", role: "none" },
  ],
  columns: [["Kampala 2019", "Mbarara 2020", "Gulu 2021", "Jinja 2022"], [12, 30, 0, 45], [150, 300, 80, 250]],
} as unknown as Dataset;

describe("meta-analysis of prevalence", () => {
  it("pools logits and shows proportions, with no z test and the line at the pooled proportion", () => {
    const { result } = runAnalysis("meta_analysis", { study: "study", input: "proportion", measure: "PLO", model: "EE", cases: "cases", total: "total", conf: "0.95" }, d);
    const eff = [[12, 150], [30, 300], [0, 80], [45, 250]].map(([x, n]) => proportionEffect("PLO", x, n));
    const w = eff.map((e) => 1 / e.vi);
    const pooled = w.reduce((a, wi, i) => a + wi * eff[i].yi, 0) / w.reduce((a, b) => a + b, 0);
    expect(Number(result.keyResults.estimate)).toBeCloseTo(invLogit(pooled), 10);
    expect(result.keyResults.p).toBeUndefined();
    expect(result.tables[1].columns).not.toContain("p");
    expect(result.charts[0]).toMatchObject({ kind: "forest", log: false });
    expect((result.charts[0] as { ref: number }).ref).toBeCloseTo(invLogit(pooled), 10);
    expect(result.tables[0].rows[2][1]).toBeCloseTo(0.5 / 81, 10);
    expect(result.methodsText).toMatch(/logit-transformed/);
  });
  it("pools on the double arcsine scale and back-transforms with the harmonic mean", () => {
    const { result } = runAnalysis("meta_analysis", { study: "study", input: "proportion", measure: "PFT", model: "REML", cases: "cases", total: "total", conf: "0.95" }, d);
    const eff = [[12, 150], [30, 300], [0, 80], [45, 250]].map(([x, n]) => proportionEffect("PFT", x, n));
    const fit = metaAnalysis(eff, "REML");
    expect(Number(result.keyResults.estimate)).toBeCloseTo(invFreemanTukey(fit.est, harmonicMean([150, 300, 80, 250])), 10);
    expect(Number(result.keyResults.pi_lower)).toBeGreaterThanOrEqual(0);
    expect(result.tables[1].notes?.[0]).toMatch(/Miller/);
  });
  it("falls back to the logit when a two-group measure is still chosen", () => {
    const { result } = runAnalysis("meta_analysis", { study: "study", input: "proportion", measure: "OR", model: "DL", cases: "cases", total: "total" }, d);
    expect(result.methodsText).toMatch(/logit-transformed/);
  });
  it("names the study with impossible counts", () => {
    const bad = structuredClone(d);
    (bad.columns[1] as number[])[1] = 400;
    expect(() => runAnalysis("meta_analysis", { study: "study", input: "proportion", measure: "PLO", model: "DL", cases: "cases", total: "total" }, bad)).toThrow(/Study "Mbarara 2020": cases and total/);
  });
  it("writes a Python script with the same transformation", () => {
    const py = pythonScript({ datasetName: "x", versionNo: 1, checksum: "c", method: "meta_analysis", params: { study: "study", input: "proportion", measure: "PFT", model: "DL", cases: "cases", total: "total" }, csvName: "x.csv" });
    expect(py).toContain("np.arcsin");
    expect(py).toContain("harmonic mean");
  });
});
