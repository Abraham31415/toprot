/* eslint-disable @typescript-eslint/no-explicit-any -- the reference file is untyped */
import { describe, expect, it } from "vitest";
import ref from "./posthoc-cox-reference.json";
import { factorialAnova, marginalMeans } from "../engine/anova2";
import { coxPH, coxZph } from "../engine/survival";
import { buildDesign } from "../engine/regression";
import type { Dataset } from "../types";

// posthoc-cox-reference.json was produced by scripts/gen_posthoc_cox_reference.R with R emmeans and survival (versions in the file).
const R = ref as Record<string, any>;
const close = (got: number, want: number, tol = 1e-7) => {
  const scale = Math.max(1, Math.abs(want));
  expect(Math.abs(got - want) / scale, `got ${got}, want ${want}`).toBeLessThan(tol);
};
function dataset(cols: Record<string, (number | string)[]>): Dataset {
  return { variables: Object.entries(cols).map(([name, c]) => ({ name, type: typeof c[0] === "number" ? "numeric" : "string", measure: typeof c[0] === "number" ? "scale" : "nominal", role: "none" })), columns: Object.values(cols) } as Dataset;
}

describe("estimated marginal means and pairwise comparisons match R emmeans", () => {
  const a = R.anova;
  const d = dataset({ y: a.data.y, A: a.data.A, B: a.data.B, x: a.data.x });
  const check = (got: ReturnType<typeof marginalMeans>, want: any, tukeyTol = 1e-5) => {
    got.means.forEach((m, i) => {
      expect(m.level).toBe(want.means.level[i]);
      close(m.emm, want.means.emm[i]); close(m.se, want.means.se[i]); expect(m.df).toBe(want.means.df[i]);
      close(m.lo, want.means.lo[i]); close(m.hi, want.means.hi[i]);
    });
    expect(got.pairs.map((p) => `${p.a} - ${p.b}`)).toEqual([want.pairs.contrast].flat());
    got.pairs.forEach((p, i) => {
      const w = (k: string) => [want.pairs[k]].flat()[i];
      close(p.diff, w("diff")); close(p.se, w("se")); close(p.t, w("t"));
      close(p.p, w("p"), tukeyTol); close(p.lo, w("lo"), tukeyTol); close(p.hi, w("hi"), tukeyTol);
    });
  };
  it("two-way ANOVA with interaction: Tukey for A, Bonferroni for B", () => {
    const fit = factorialAnova(d, "y", ["A", "B"], [], { interactions: true, ssType: 3 });
    check(marginalMeans(fit, d, "A", [], "tukey", 0.95), a.interaction_A_tukey);
    check(marginalMeans(fit, d, "B", [], "bonferroni", 0.95), a.interaction_B_bonf);
  });
  it("ANCOVA with the covariate held at its mean, 95% and 90% intervals", () => {
    const fit = factorialAnova(d, "y", ["A", "B"], ["x"], { interactions: false, ssType: 3 });
    check(marginalMeans(fit, d, "A", ["x"], "tukey", 0.95), a.ancova_A_tukey);
    check(marginalMeans(fit, d, "A", ["x"], "bonferroni", 0.9), a.ancova_A_bonf90);
  });
});

describe("proportional-hazards test matches R survival::cox.zph", () => {
  it("per term and global, Breslow ties, KM transform", () => {
    const c = R.cox;
    const d = dataset({ time: c.data.time, status: c.data.status, z: c.data.z, g: c.data.g });
    const des = buildDesign(d, null, [{ name: "z", categorical: false }, { name: "g", categorical: true }], [], [], ["time", "status"]);
    const X = des.X.map((r) => r.slice(1));
    const time = des.rows.map((i) => c.data.time[i]), ev = des.rows.map((i) => c.data.status[i]);
    const m = coxPH(time, ev, X);
    m.coefs.forEach((cf, j) => close(cf.b, c.beta[j], 1e-6));
    const terms = des.terms.slice(1).map((t) => ({ label: t.label, columns: t.columns.map((j) => j - 1) }));
    const z = coxZph(time, ev, X, m.coefs.map((cf) => cf.b), m.cov, terms);
    z.rows.forEach((r, i) => { expect(r.label).toBe(c.zph.term[i]); close(r.chisq, c.zph.chisq[i], 1e-6); expect(r.df).toBe(c.zph.df[i]); close(r.p, c.zph.p[i], 1e-6); });
    close(z.global.chisq, c.zph.chisq[2], 1e-6); expect(z.global.df).toBe(3); close(z.global.p, c.zph.p[2], 1e-6);
    expect(z.scaled).toHaveLength(ev.filter((e) => e === 1).length);
  });
});
