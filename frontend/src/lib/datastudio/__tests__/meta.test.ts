import { describe, expect, it } from "vitest";
import ref from "./metafor-reference.json";
import { binaryEffect, continuousEffect, metaAnalysis, type Model } from "../engine/meta";
import { runAnalysis } from "../engine/run";
import type { Dataset } from "../types";

// Every expected number below was produced by R 4.5.1 with metafor 5.2.1 (escalc and rma with test = "z", then predict), from the
// script in __tests__/metafor-reference.R. The datasets are metafor's own dat.bcg and dat.normand1999, plus a small table with a zero cell.

type Fit = { method: string; est: number; se: number; ci_lb: number; ci_ub: number; z: number; p: number; tau2: number; I2: number; H2: number; Q: number; Qp: number; k: number; pi_lb: number | null; pi_ub: number | null };
type Case = { data: Record<string, (number | string)[]>; yi: number[]; vi: number[]; fits: Fit[] };
const R = ref as unknown as Record<string, Case>;
const MODEL: Record<string, Model> = { EE: "EE", DL: "DL", REML: "REML" };
const close = (a: number, b: number, tol = 1e-6) => expect(Math.abs(a - b), `${a} vs ${b}`).toBeLessThanOrEqual(tol * Math.max(1, Math.abs(b)));

function checkFit(name: string, effects: { yi: number; vi: number }[]) {
  for (const f of R[name].fits) {
    const m = metaAnalysis(effects, MODEL[f.method]);
    expect(m.k).toBe(f.k);
    close(m.est, f.est); close(m.se, f.se); close(m.ciLo, f.ci_lb); close(m.ciHi, f.ci_ub); close(m.z, f.z); close(m.p, f.p, 1e-5);
    close(m.tau2, f.tau2, 1e-5); close(m.I2, f.I2, 1e-5); close(m.H2, f.H2, 1e-5); close(m.Q, f.Q); close(m.Qp, f.Qp, 1e-5);
    if (f.method === "EE") expect(m.piLo).toBeNull();
    else { close(m.piLo!, f.pi_lb!, 1e-5); close(m.piHi!, f.pi_ub!, 1e-5); }
  }
}

describe("meta-analysis against metafor", () => {
  for (const measure of ["RR", "OR", "RD"] as const) {
    it(`BCG vaccine trials, ${measure}: effect sizes and EE, DL and REML fits`, () => {
      const c = R[`bcg_${measure}`];
      const effects = c.data.ai.map((_, i) => binaryEffect(measure, Number(c.data.ai[i]), Number(c.data.bi[i]), Number(c.data.ci[i]), Number(c.data.di[i])));
      effects.forEach((e, i) => { close(e.yi, c.yi[i]); close(e.vi, c.vi[i]); });
      checkFit(`bcg_${measure}`, effects);
    });
  }
  for (const measure of ["MD", "SMD"] as const) {
    it(`Normand 1999 length-of-stay trials, ${measure}`, () => {
      const c = R[`normand_${measure}`];
      const effects = c.data.m1.map((_, i) => continuousEffect(measure, Number(c.data.m1[i]), Number(c.data.sd1[i]), Number(c.data.n1[i]), Number(c.data.m2[i]), Number(c.data.sd2[i]), Number(c.data.n2[i])));
      effects.forEach((e, i) => { close(e.yi, c.yi[i]); close(e.vi, c.vi[i]); });
      checkFit(`normand_${measure}`, effects);
    });
  }
  it("adds 0.5 to every cell of a table with a zero cell, as metafor does", () => {
    const c = R.zero_OR;
    const effects = c.data.ai.map((_, i) => binaryEffect("OR", Number(c.data.ai[i]), Number(c.data.bi[i]), Number(c.data.ci[i]), Number(c.data.di[i])));
    effects.forEach((e, i) => { close(e.yi, c.yi[i]); close(e.vi, c.vi[i]); });
    checkFit("zero_OR", effects);
  });
  it("refuses fewer than two studies and impossible inputs", () => {
    expect(() => metaAnalysis([{ yi: 0, vi: 1 }], "DL")).toThrow(/at least two studies/);
    expect(() => metaAnalysis([{ yi: 0, vi: 0 }, { yi: 1, vi: 1 }], "DL")).toThrow(/variance above zero/);
    expect(() => binaryEffect("OR", -1, 2, 3, 4)).toThrow();
    expect(() => continuousEffect("SMD", 1, 0, 10, 1, 0, 10)).toThrow(/pooled SD/);
  });
});

describe("the Data Studio method", () => {
  const bcg = R.bcg_RR.data;
  const d: Dataset = {
    variables: [
      { name: "study", type: "string", measure: "nominal", role: "none" },
      { name: "e1", type: "numeric", measure: "scale", role: "none" }, { name: "n1", type: "numeric", measure: "scale", role: "none" },
      { name: "e2", type: "numeric", measure: "scale", role: "none" }, { name: "n2", type: "numeric", measure: "scale", role: "none" },
    ],
    columns: [
      bcg.study.map(String),
      bcg.ai.map(Number), bcg.ai.map((a, i) => Number(a) + Number(bcg.bi[i])),
      bcg.ci.map(Number), bcg.ci.map((c, i) => Number(c) + Number(bcg.di[i])),
    ],
  } as unknown as Dataset;

  it("pools events and group sizes into the same REML risk ratio as metafor, shown exponentiated with a forest plot", () => {
    const { result } = runAnalysis("meta_analysis", { study: "study", input: "binary", measure: "RR", model: "REML", e1: "e1", n1: "n1", e2: "e2", n2: "n2", conf: "0.95" }, d);
    const f = R.bcg_RR.fits.find((x) => x.method === "REML")!;
    close(Number(result.keyResults.estimate), Math.exp(f.est));
    close(Number(result.keyResults.ci_lower), Math.exp(f.ci_lb));
    close(Number(result.keyResults.tau2), f.tau2, 1e-5);
    close(Number(result.keyResults.I2), f.I2, 1e-5);
    expect(result.charts[0]).toMatchObject({ kind: "forest", log: true, ref: 1, dataLabel: "Events", effectLabel: "RR [95% CI]" });
    expect(result.tables.map((t) => t.title)).toEqual(["Studies", "Pooled estimate: random-effects model (restricted maximum likelihood)", "Heterogeneity", "Egger's test for funnel plot asymmetry"]);
    expect(result.methodsText).not.toContain("—");
  });
  it("names the study with impossible counts", () => {
    const bad = structuredClone(d);
    (bad.columns[1] as number[])[3] = 999999;
    expect(() => runAnalysis("meta_analysis", { study: "study", input: "binary", measure: "OR", model: "DL", e1: "e1", n1: "n1", e2: "e2", n2: "n2" }, bad)).toThrow(/Study ".+": events must be whole numbers/);
  });
});
