import { describe, expect, it } from "vitest";
import REF from "./more-tables-reference.json";
import { runAnalysis } from "../engine/run";
import { analyseFactors, isRatio, type Estimate, type FactorsResult } from "../engine/factors";
import { METHOD_BY_ID } from "../engine/registry";
import type { Cell, Dataset, Variable } from "../types";

// more-tables-reference.json: scripts/gen_more_tables_reference.py (statsmodels GLM Poisson with HC0, OLS, PHReg with Breslow ties and
// survdiff; Wilson intervals, rank AUC and DeLong's variance). Made-up data.
const close = (got: number | null | undefined, want: number, tol = 1e-6) => expect(Math.abs(got! - want) / Math.max(1, Math.abs(want)), `got ${got}, want ${want}`).toBeLessThan(tol);
const YN = { "0": "No", "1": "Yes" };
const V = (name: string, over: Partial<Variable> = {}): Variable => ({ name, type: "string", measure: "nominal", ...over });
const data = REF.data as unknown as Record<string, Cell[]>;
const study: Dataset = {
  variables: [V("y", { type: "numeric", label: "Anaemia", valueLabels: YN }), V("score", { type: "numeric", measure: "scale", label: "Quality of life score" }), V("time", { type: "numeric", measure: "scale", label: "Months followed" }),
    V("died", { type: "numeric", label: "Died", valueLabels: YN }), V("age", { type: "numeric", measure: "scale", label: "Age (years)" }), V("sex", { label: "Sex" }), V("region", { label: "Region" }), V("water", { label: "Water source" })],
  columns: ["y", "score", "time", "died", "age", "sex", "region", "water"].map((k) => data[k]),
};
const all = ["age", "sex", "region", "water"];
const E = 'C(region, Treatment("East"))[T.';
const same = (e: Estimate | null, want: number[], tol = 1e-6, ciTol = tol) => { if (!isRatio(e)) throw new Error(`no estimate: ${JSON.stringify(e)}`); close(e.est, want[0], tol); close(e.lo, want[1], ciTol); close(e.hi, want[2], ciTol); close(e.p, want[3], tol); };
const F = (r: FactorsResult, n: string) => r.factors.find((f) => f.name === n)!, L = (r: FactorsResult, n: string, v: string) => F(r, n).levels.find((l) => l.value === v)!;
/** The crude and adjusted estimates of every factor against one reference block, as statsmodels names its columns. */
function matches(r: FactorsResult, ref: { crude: Record<string, Record<string, number[]>>; adjusted: Record<string, number[]> }, tol = 1e-6, ciTol = tol) {
  same(F(r, "age").crude, ref.crude.age.age, tol, ciTol);
  same(L(r, "sex", "Male").crude, ref.crude.sex["C(sex)[T.Male]"], tol, ciTol);
  for (const g of ["Central", "North", "West"]) same(L(r, "region", g).crude, ref.crude.region[`${E}${g}]`], tol, ciTol);
  same(L(r, "water", "Well").crude, ref.crude.water["C(water)[T.Well]"], tol, ciTol);
  same(F(r, "age").adjusted, ref.adjusted.age, tol, ciTol);
  same(L(r, "sex", "Male").adjusted, ref.adjusted["C(sex)[T.Male]"], tol, ciTol);
  for (const g of ["Central", "North", "West"]) same(L(r, "region", g).adjusted, ref.adjusted[`${E}${g}]`], tol, ciTol);
  same(L(r, "water", "Well").adjusted, ref.adjusted["C(water)[T.Well]"], tol, ciTol);
}

describe("prevalence ratios, against statsmodels Poisson with robust errors", () => {
  const r = analyseFactors(study, { measure: "pr", outcome: "y", factors: all, adjusted: all, references: { region: "East" }, conf: 0.95 });
  it("crude and adjusted ratios, leaving out the category where no one has the outcome", () => {
    matches(r, REF.pr);
    expect(L(r, "water", "River").crude).toEqual({ why: 'no one in "River" has the outcome' });
    expect(F(r, "water").crudeSetAside).toEqual([{ level: "River", n: expect.any(Number) }]);
    expect(r.model).toMatchObject({ n: REF.pr.adjusted_n, setAside: [{ factor: "Water source", level: "River", n: REF.pr.set_aside, all: false }] });
    close(r.model!.aic, REF.pr.aic, 1e-9);
    close(F(r, "region").adjustedP, (REF.pr.terms as Record<string, number>)[E.slice(0, -3)], 1e-6);
  });
  it("draws the odds ratio table with prevalence ratios", () => {
    const t = runAnalysis("prevalence_ratios", { outcome: "y", factors: all, adjusted: all, references: { region: "East" } }, study).result;
    expect(t.tables[0].title).toBe("Factors associated with Anaemia: prevalence ratios");
    expect(t.tables[0].columns.slice(4)).toEqual(["Crude PR (95% CI)", "Crude p", "Adjusted PR (95% CI)", "Adjusted p"]);
    expect(t.warnings.map((w) => w.text).join(" ")).toContain('Water source: no one in "River" has the outcome, so the crude and adjusted prevalence ratios leave out');
    expect(t.methodsText).toContain("Poisson regression with robust (sandwich) standard errors");
  });
});

describe("a continuous outcome, against statsmodels OLS", () => {
  const r = analyseFactors(study, { measure: "beta", outcome: "score", factors: all, adjusted: all, references: { region: "East" }, conf: 0.95 });
  it("crude and adjusted differences in means, with nothing left out", () => {
    // 1e-7, and CIs 3e-7: the t distribution behind p-values and CIs is good to about 1e-7.
    matches(r, REF.lin, 1e-7, 3e-7);
    same(L(r, "water", "River").crude, REF.lin.crude.water["C(water)[T.River]"], 1e-7, 3e-7);
    expect(r.model).toMatchObject({ n: REF.lin.adjusted_n, setAside: [] });
    close(r.model!.r2, REF.lin.r2, 1e-10); close(r.model!.adjR2, REF.lin.adj_r2, 1e-10); close(r.model!.f, REF.lin.f[0], 1e-9); close(r.model!.fP, REF.lin.f[1], 1e-8);
    close(r.model!.breuschPagan!.stat, REF.lin.breusch_pagan, 1e-8);
    close(F(r, "region").adjustedP, (REF.lin.terms as Record<string, number>)[E.slice(0, -3)], 1e-8);
  });
  it("tests categories with the t-test and one-way ANOVA", () => {
    expect(F(r, "sex").test).toMatchObject({ name: "t-test (equal variances)" });
    close(F(r, "sex").test!.p, REF.lin.ttest_sex[1], 1e-9);
    close(F(r, "region").test!.stat, REF.lin.anova_region[0], 1e-9); close(F(r, "region").test!.p, REF.lin.anova_region[1], 1e-9);
  });
  it("shows the mean (SD) in each category and 0 for the reference", () => {
    const t = runAnalysis("factors_continuous", { outcome: "score", factors: all, adjusted: all, references: { region: "East" } }, study).result.tables[0];
    expect(t.columns).toEqual(["Factor", "n", "Quality of life score, mean (SD)", "Crude β (95% CI)", "Crude p", "Adjusted β (95% CI)", "Adjusted p"]);
    const east = t.rows.find((x) => String(x[0]).trim() === "East")!;
    expect(east[3]).toBe("0 (reference)");
    expect(String(east[2])).toMatch(/^\d+\.\d \(\d+\.\d\)$/);
    expect(t.rows.find((x) => String(x[0]).startsWith("Age"))![0]).toBe("Age (years), per unit");
  });
});

describe("hazard ratios, against statsmodels PHReg (Breslow ties) and survdiff", () => {
  const r = analyseFactors(study, { measure: "hr", outcome: "died", time: "time", factors: all, adjusted: all, references: { region: "East" }, conf: 0.95 });
  it("crude and adjusted hazard ratios, leaving out the category with no events", () => {
    matches(r, REF.hr, 1e-5);
    expect(r.model).toMatchObject({ n: REF.hr.adjusted_n, events: REF.hr.events, setAside: [{ level: "River", n: REF.hr.set_aside }] });
    close(r.model!.lr, REF.hr.llr, 1e-6);
  });
  it("log-rank tests for the categories", () => {
    for (const c of ["sex", "region", "water"] as const) { close(F(r, c).test!.stat, REF.hr.logrank[c][0], 1e-9); close(F(r, c).test!.p, REF.hr.logrank[c][1], 1e-9); }
  });
  it("shows events n (%) and checks proportional hazards", () => {
    const out = runAnalysis("hazard_ratios", { outcome: "died", time: "time", factors: all, adjusted: all, references: { region: "East" } }, study).result;
    expect(out.tables[0].columns).toEqual(["Factor", "n", "Died: Yes, n (%)", "Crude HR (95% CI)", "Crude p", "Adjusted HR (95% CI)", "Adjusted p"]);
    expect(out.tables[0].title).toBe("Factors associated with time to Died");
    expect(out.assumptions.map((a) => a.name)).toContain("Proportional hazards (Schoenfeld residuals)");
    expect(() => runAnalysis("hazard_ratios", { outcome: "died", time: "time", factors: ["time"] }, study)).toThrow(/follow-up time/);
  });
});

describe("several diagnostic tests side by side, against Wilson intervals and DeLong", () => {
  const T = REF.tests_data as unknown as Record<string, Cell[]>;
  const dx: Dataset = { variables: [V("ref", { label: "Culture" }), V("t1", { label: "Rapid test" }), V("t2", { label: "Microscopy" }), V("t3", { label: "Antigen test" }), V("t4", { type: "numeric", measure: "scale", label: "Biomarker" })], columns: ["ref", "t1", "t2", "t3", "t4"].map((k) => T[k]) };
  const out = runAnalysis("diagnostic_compare", { reference: "ref", diseased: "Positive", tests: ["t1", "t2", "t3", "t4"], positives: { t3: "Reactive" } }, dx).result;
  const row = (name: string) => out.tables[0].rows.find((x) => x[0] === name)!;
  const pc = (w: number[]) => `${(100 * w[0]).toFixed(1)} (${(100 * w[1]).toFixed(1)} to ${(100 * w[2]).toFixed(1)})`;
  const auc = (a: number[]) => `${a[0].toFixed(2)} (${Math.max(0, a[0] - 1.959963984540054 * a[1]).toFixed(2)} to ${Math.min(1, a[0] + 1.959963984540054 * a[1]).toFixed(2)})`;
  it("gives each yes/no test its sensitivity, specificity, predictive values, accuracy and AUC", () => {
    for (const [name, key] of [["Rapid test", "t1"], ["Microscopy", "t2"], ["Antigen test", "t3"]] as const) {
      const r = REF.tests[key] as { n: number; cells: number[]; sens: number[]; spec: number[]; ppv: number[]; npv: number[]; acc: number[]; auc: number[] };
      expect(row(name)).toEqual([name, r.n, pc(r.sens), pc(r.spec), pc(r.ppv), pc(r.npv), pc(r.acc), auc(r.auc)]);
      expect(out.tables[1].rows.find((x) => x[0] === name)!.slice(2, 6)).toEqual(r.cells);
      close(out.keyResults[`sensitivity_${key}`] as number, r.sens[0], 1e-12);
    }
  });
  it("gives a measurement its AUC only, and asks which answer is positive when it cannot tell", () => {
    expect(row("Biomarker")).toEqual(["Biomarker", REF.tests.t4.n, "", "", "", "", "", auc(REF.tests.t4.auc)]);
    close(out.keyResults.auc_t4 as number, REF.tests.t4.auc[0], 1e-12);
    const ask = runAnalysis("diagnostic_compare", { reference: "ref", diseased: "Positive", tests: ["t1", "t3"] }, dx).result;
    expect(ask.tables[0].rows.find((x) => x[0] === "Antigen test")![7]).toBe("Not estimable");
    expect(ask.tables[0].notes!.join(" ")).toContain("Antigen test: choose which answer counts as a positive result");
  });
  it("offers the answer to count only for tests not written as yes or no", () => {
    expect(METHOD_BY_ID.get("diagnostic_compare")!.fields.find((f) => f.key === "positives")!.takes).toBe("unclear");
  });
});
