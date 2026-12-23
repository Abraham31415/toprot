import { describe, expect, it } from "vitest";
import { runAnalysis } from "../engine/run";
import { mulberry32 } from "../engine/resample";
import { clusterGroups } from "../engine/clustered";
import { validateParams } from "../engine/params";
import type { Dataset } from "../types";

// Two-eye data: 150 patients, most with both eyes; a patient effect makes a patient's eyes alike. Reference values come from statsmodels
// 0.15 (GEE, and MixedLM with REML) run on the same data, written out from this generator.
function twoEyes(): Dataset {
  const r = mulberry32(42);
  const norm = () => { let u = 0; while (!u) u = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r()); };
  const pid: string[] = [], age: number[] = [], eye: string[] = [], trt: number[] = [], iop: number[] = [], glauc: number[] = [], cnt: number[] = [];
  for (let k = 0; k < 150; k++) {
    const a = 40 + Math.round(r() * 40), u = norm() * 2, ub = norm() * 0.8;
    const eyes = r() < 0.15 ? ["R"] : ["R", "L"];
    for (const e of eyes) {
      const t = r() < 0.4 ? 1 : 0;
      pid.push(`P${k}`); age.push(a); eye.push(e); trt.push(t);
      iop.push(Math.round((14 + 0.08 * a - 2 * t + (e === "L" ? 0.3 : 0) + u + norm() * 1.5) * 10) / 10);
      glauc.push(r() < 1 / (1 + Math.exp(-(-6 + 0.08 * a + 0.8 * t + ub))) ? 1 : 0);
      const mu = Math.exp(-1 + 0.02 * a + 0.4 * t + ub * 0.5);
      let c = 0; const L = Math.exp(-mu); let pr = 1; do { c++; pr *= r(); } while (pr > L); cnt.push(c - 1);
    }
  }
  return { variables: [
    { name: "pid", type: "string", measure: "nominal", role: "cluster" }, { name: "age", type: "numeric", measure: "scale" }, { name: "eye", type: "string", measure: "nominal" },
    { name: "trt", type: "numeric", measure: "scale" }, { name: "iop", type: "numeric", measure: "scale" }, { name: "glauc", type: "numeric", measure: "nominal" }, { name: "cnt", type: "numeric", measure: "scale" }],
    columns: [pid, age, eye, trt, iop, glauc, cnt] };
}
const d = twoEyes();
const row = (rows: unknown[][], name: string) => rows.find((r) => r[0] === name)!;
const close = (a: unknown, b: number, tol: number) => expect(Math.abs((a as number) - b)).toBeLessThan(tol);

describe("GEE matches statsmodels", () => {
  it("linear, exchangeable", () => {
    const res = runAnalysis("gee", { family: "gaussian", outcome: "iop", predictors: ["age", "trt", "eye"], cluster: "pid", corstr: "exchangeable" }, d).result;
    const t = res.tables[0].rows;
    close(row(t, "(Intercept)")[1], 15.18067791, 1e-6); close(row(t, "(Intercept)")[2], 0.82074446, 1e-6);
    close(row(t, "age")[1], 0.06147225, 1e-7); close(row(t, "age")[2], 0.01357653, 1e-7);
    close(row(t, "eye: R (vs L)")[1], 0.05510024, 1e-6); close(row(t, "eye: R (vs L)")[2], 0.17525024, 1e-6);
    close(row(t, "trt")[1], -1.81343683, 1e-6); close(row(t, "trt")[2], 0.24966411, 1e-6);
    close(res.tables[1].rows[0][6], 0.5630707, 1e-6);
  });
  it("linear, independence", () => {
    const t = runAnalysis("gee", { family: "gaussian", outcome: "iop", predictors: ["age", "trt", "eye"], cluster: "pid", corstr: "independence" }, d).result.tables[0].rows;
    close(row(t, "trt")[1], -1.69880503, 1e-6); close(row(t, "trt")[2], 0.28420517, 1e-6);
  });
  it("logistic, exchangeable, with odds ratios", () => {
    const res = runAnalysis("gee", { family: "binomial", outcome: "glauc", event: "1", predictors: ["age", "trt"], cluster: "pid", corstr: "exchangeable" }, d).result;
    const t = res.tables[0].rows;
    close(row(t, "age")[1], 0.07284154, 1e-6); close(row(t, "age")[2], 0.0138158, 1e-6);
    close(row(t, "trt")[1], 0.96532454, 1e-6); close(row(t, "trt")[2], 0.27299622, 1e-6);
    close(row(t, "trt")[5], Math.exp(0.96532454), 1e-5);
    close(res.tables[1].rows[0][6], 0.14788356, 1e-6);
    expect(res.charts[0]).toMatchObject({ kind: "forest", log: true, ref: 1 });
  });
  it("Poisson, exchangeable", () => {
    const t = runAnalysis("gee", { family: "poisson", outcome: "cnt", predictors: ["age", "trt"], cluster: "pid", corstr: "exchangeable" }, d).result.tables[0].rows;
    close(row(t, "trt")[1], 0.43668294, 1e-6); close(row(t, "trt")[2], 0.10636928, 1e-6);
  });
});

describe("linear mixed model", () => {
  it("matches statsmodels MixedLM (REML) estimates and variances", () => {
    const res = runAnalysis("mixed_linear", { outcome: "iop", predictors: ["age", "trt", "eye"], cluster: "pid" }, d).result;
    const t = res.tables[0].rows;
    close(row(t, "(Intercept)")[1], 15.18349026, 1e-5); close(row(t, "age")[1], 0.06147885, 1e-6); close(row(t, "trt")[1], -1.81861038, 1e-5);
    // Standard errors are lme4's (sigma² (X'V⁻¹X)⁻¹); statsmodels' differ by under 0.2%.
    expect(Math.abs((row(t, "trt")[2] as number) / 0.23159543 - 1)).toBeLessThan(0.002);
    const re = res.tables[1].rows[0];
    close(re[2], 2.79327737, 1e-4); close(re[3], 1.97899064, 1e-4);
    close(re[4], 2.79327737 / (2.79327737 + 1.97899064), 1e-4);
    expect(re[6] as number).toBeLessThan(0.001);
  });
  it("gives zero between-cluster variance when clusters are no more alike than chance", () => {
    const r = mulberry32(9);
    const n = 200;
    const dd: Dataset = { variables: [{ name: "g", type: "string", measure: "nominal" }, { name: "y", type: "numeric", measure: "scale" }],
      columns: [Array.from({ length: n }, (_, i) => `c${i % 50}`), Array.from({ length: n }, (_, i) => (i < 100 ? r() : r()))] };
    const res = runAnalysis("mixed_linear", { outcome: "y", cluster: "g" }, dd).result;
    expect(res.tables[1].rows[0][2] as number).toBeLessThan(0.01);
  });
});

describe("checks", () => {
  it("groups rows by cluster in order of appearance", () => {
    expect(clusterGroups(["a", "b", "a", "c", "b"])).toEqual([[0, 2], [1, 4], [3]]);
  });
  it("needs a cluster, refuses it as a predictor, and warns about few clusters or none repeated", () => {
    expect(() => validateParams("gee", { outcome: "iop", predictors: ["age"] }, d)).toThrow(/Choose cluster/);
    expect(() => runAnalysis("gee", { family: "gaussian", outcome: "iop", predictors: ["pid"], cluster: "pid" }, d)).toThrow(/cluster variable/);
    const few = { ...d, columns: d.columns.map((c) => c.slice(0, 40)) };
    const w = runAnalysis("gee", { family: "gaussian", outcome: "iop", predictors: ["age"], cluster: "pid" }, few).result.warnings.map((x) => x.text).join(" ");
    expect(w).toMatch(/Only \d+ clusters/);
    const single = { ...d, columns: d.columns.map((c, j) => (j === 0 ? c.map((_, i) => `x${i}`) : c)) };
    expect(runAnalysis("gee", { family: "gaussian", outcome: "iop", predictors: ["age"], cluster: "pid" }, single).result.warnings.map((x) => x.text).join(" ")).toMatch(/only one row/);
  });
});
