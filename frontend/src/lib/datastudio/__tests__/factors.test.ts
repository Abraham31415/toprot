import { describe, expect, it } from "vitest";
import REF from "./factors-reference.json";
import { fisherExact } from "@/lib/stats/tests";
import { runAnalysis } from "../engine/run";
import { analyseFactors, isRatio, type Estimate } from "../engine/factors";
import { fisherTwoColumns } from "../engine/fisher";
import { levelChoices, validateParams } from "../engine/params";
import { METHOD_BY_ID } from "../engine/registry";
import { pythonScript, resultToCsv } from "../export";
import { stackRows } from "../phone";
import { prefillParams } from "../planned";
import { rolePrefill } from "../protocol-vars";
import { DEFAULT_REPORT, formatCell, tableHtml } from "@/components/datastudio/result-view";
import type { Cell, Dataset, Variable } from "../types";

// factors-reference.json: scripts/gen_factors_reference.py (statsmodels, SciPy, and brute force for Fisher's exact test). Made-up data.
const close = (got: number | null | undefined, want: number, tol = 1e-7) => expect(Math.abs(got! - want) / Math.max(1, Math.abs(want)), `got ${got}, want ${want}`).toBeLessThan(tol);
const YN = { "0": "No", "1": "Yes" };
const V = (name: string, over: Partial<Variable> = {}): Variable => ({ name, type: "string", measure: "nominal", ...over });
const data = REF.data as unknown as Record<string, Cell[]>;
const study: Dataset = {
  variables: [V("y", { type: "numeric", label: "Dry eye", valueLabels: YN }), V("age", { type: "numeric", measure: "scale", label: "Age (years)" }), V("sex", { label: "Sex" }), V("region", { label: "Region" }), V("smoker", { type: "numeric", label: "Smokes now", valueLabels: YN }), V("water", { label: "Water source" })],
  columns: ["y", "age", "sex", "region", "smoker", "water"].map((k) => data[k]),
};
const all = ["age", "sex", "region", "smoker", "water"];
const same = (e: Estimate | null, want: number[]) => { if (!isRatio(e)) throw new Error(`no estimate: ${JSON.stringify(e)}`); close(e.est, want[0], 1e-6); close(e.lo, want[1], 1e-6); close(e.hi, want[2], 1e-6); close(e.p, want[3], 1e-6); };
const R = analyseFactors(study, { outcome: "y", factors: all, adjusted: ["age", "sex", "region", "water"], references: { region: "East" }, conf: 0.95 });
const F = (n: string, r = R) => r.factors.find((f) => f.name === n)!, L = (n: string, v: string, r = R) => F(n, r).levels.find((l) => l.value === v)!;
const E = 'C(region, Treatment("East"))[T.';

describe("factors associated with an outcome, against statsmodels and SciPy", () => {
  it("crude odds ratios, for a number and for categories with a chosen reference", () => {
    same(F("age").crude, REF.crude.age.age);
    same(L("sex", "Male").crude, REF.crude.sex["C(sex)[T.Male]"]);
    same(L("smoker", "1").crude, REF.crude.smoker["C(smoker)[T.1.0]"]);
    const region = REF.crude.region as Record<string, number[]>;
    for (const k of ["Central", "North", "West"]) same(L("region", k).crude, region[`${E}${k}]`]);
    expect(L("region", "East").crude).toBe("reference");
  });
  it("chi-square where expected counts allow it, and Fisher's exact test where they are small", () => {
    for (const k of ["sex", "region", "smoker"] as const) { expect(F(k).test!.name).toBe("Chi-square test"); close(F(k).test!.stat, REF.chi[k].chi2); close(F(k).test!.p, REF.chi[k].p); expect(F(k).test!.df).toBe(REF.chi[k].df); }
    expect(F("water").test!.name).toBe("Fisher's exact test");
    close(F("water").test!.p, REF.fisher_water);
  });
  it("adjusted odds ratios, leaving out the category where no one has the outcome", () => {
    const a = REF.adjusted as Record<string, number[]>;
    same(F("age").adjusted, a.age); same(L("sex", "Male").adjusted, a["C(sex)[T.Male]"]); same(L("water", "Well").adjusted, a["C(water)[T.Well]"]);
    for (const k of ["Central", "North", "West"]) same(L("region", k).adjusted, a[`${E}${k}]`]);
    expect(R.model).toMatchObject({ n: REF.adjusted_n, events: REF.adjusted_events, setAside: [{ factor: "Water source", level: "River", n: REF.set_aside, all: false }] });
    close(R.model!.lr, REF.adjusted_llr, 1e-6);
    close(F("region").adjustedP, REF.adjusted_terms['C(region, Treatment("East"))'], 1e-6);
    expect(F("smoker").adjusted).toBeNull();
  });
  it("the same people for crude and adjusted, when asked", () => {
    const r = analyseFactors(study, { outcome: "y", factors: ["age", "sex"], adjusted: ["age", "sex"], sameRows: true, conf: 0.95 });
    expect([F("age", r).n, F("sex", r).n, r.model!.n]).toEqual([REF.same_rows.n, REF.same_rows.n, REF.same_rows.n]);
    same(F("age", r).crude, REF.same_rows.age.age); same(L("sex", "Male", r).crude, REF.same_rows.sex["C(sex)[T.Male]"]);
  });
  it("Fisher's exact test agrees with every table worked through one by one, and with the two by two version", () => {
    for (const f of REF.fisher) { const t = f.table as [number, number][]; close(fisherTwoColumns(t), f.p, 1e-9); close(fisherTwoColumns(t.map(([a, b]) => [b, a])), f.p, 1e-9); }
    for (const [a, b, c, d] of [[3, 9, 11, 4], [0, 12, 5, 30], [40, 200, 9, 20]]) close(fisherTwoColumns([[a, b], [c, d]]), fisherExact(a, b, c, d).pTwoSided, 1e-9);
  });
  it("gives up on a very large table instead of hanging", () => {
    const t0 = Date.now(), p = fisherTwoColumns(Array.from({ length: 30 }, (_, i) => [300 + i * 7, 320 + i * 3] as [number, number]));
    expect(p === null || (p >= 0 && p <= 1)).toBe(true);
    expect(Date.now() - t0).toBeLessThan(8000);
  });
});

const run = (params: Record<string, unknown>, d = study) => runAnalysis("associated_factors", { outcome: "y", factors: all, ...params }, d).result;
const row = (r: ReturnType<typeof run>, name: string) => r.tables[0].rows.find((x) => String(x[0]).trim().startsWith(name))!;

describe("the combined table", () => {
  const r = run({ adjusted: ["age", "sex", "region", "water"], references: { region: "East" } }), t = r.tables[0];
  it("puts counts, crude and adjusted estimates on one row for each category, with the reference shown", () => {
    expect(t.columns).toEqual(["Factor", "n", expect.stringMatching(/^Dry eye: Yes \(N = /), expect.stringMatching(/^Dry eye: No \(N = /), "Crude OR (95% CI)", "Crude p", "Adjusted OR (95% CI)", "Adjusted p"]);
    expect(row(r, "East")).toEqual(["   East", 107, "28 (26.2)", "79 (73.8)", "1 (reference)", "", "1 (reference)", ""]);
    expect(row(r, "Male").slice(2, 8)).toEqual(["52 (35.9)", "93 (64.1)", "1.42 (0.88 to 2.29)", "", "1.52 (0.92 to 2.53)", ""]);
    expect(t.rows.every((x) => x.length === t.columns.length) && t.kinds!.length === t.columns.length).toBe(true);
  });
  it("says why a row is not estimable and keeps the rest", () => {
    expect(row(r, "River").slice(4)).toEqual(["Not estimable", "", "Not estimable", ""]);
    expect(t.notes!.join(" ")).toContain('Water source: River because no one in "River" has the outcome');
    expect(r.warnings.map((w) => w.text).join(" ")).toContain("leaves out those 7 people");
  });
  it("says how many people each estimate uses and which test gave each p-value", () => {
    const notes = t.notes!.join(" ");
    expect(notes).toContain(`The adjusted model has ${REF.adjusted_n} people (${REF.adjusted_events} with the outcome)`);
    expect(notes).toMatch(/Chi-square test for Sex, Region and Smokes now; Fisher's exact test for Water source/);
  });
  it("is crude only when nothing is adjusted, and gives column percentages when asked", () => {
    const c = run({ percent: "column" });
    expect(c.tables[0].columns).toHaveLength(6);
    expect(row(c, "Male")[2]).toBe("52 (52.0)");
  });
  it("describes how the factors were chosen from the results, not from what it is told", () => {
    const m = run({ adjusted: ["sex", "smoker"], cutoff: 0.2 }).methodsText;
    expect(m).toContain("Factors with a crude p-value below 0.20 were considered for the adjusted model, and Sex and Smokes now were included.");
    expect(m).toContain("Age (years) and Water source were below the cut-off but not included.");
    expect(run({ adjusted: ["region"], cutoff: 0.01 }).methodsText).toContain("Region was included regardless of the crude p-value.");
  });
  it("records the answer counted as the outcome", () => {
    const out = runAnalysis("associated_factors", { outcome: "sex", factors: ["age"] }, study);
    expect(out.params.event).toBe("Male");
    const coded: Dataset = { variables: [V("o", { type: "numeric", valueLabels: { "1": "Yes", "2": "No" } }), V("g")], columns: [[1, 1, 2, 2, 1, 2, 2, 2], ["a", "b", "a", "b", "a", "b", "a", "b"]] };
    expect(runAnalysis("associated_factors", { outcome: "o", factors: ["g"] }, coded).params.event).toBe("1");
  });
});

describe("one bad factor never loses the table", () => {
  const n = 120, col = (f: (i: number) => Cell) => Array.from({ length: n }, (_, i) => f(i));
  const d: Dataset = {
    variables: [V("out", { type: "numeric", valueLabels: YN }), V("grp"), V("site"), V("one"), V("perfect", { type: "numeric", measure: "scale" }), V("twin"), V("blank", { type: "numeric", measure: "scale" }), V("id")],
    columns: [col((i) => (i % 3 === 0 ? 1 : 0)), col((i) => (i % 2 ? "a" : "b")), col((i) => (i < 5 ? "Small" : i % 2 ? "Big" : "Mid")), col(() => "x"), col((i) => (i % 3 === 0 ? 50 + i : i / 10)), col((i) => (i % 2 ? "p" : "q")), col(() => null), col((i) => `n${i}`)],
  };
  const go = (factors: string[], adjusted: string[], over = {}) => runAnalysis("associated_factors", { outcome: "out", factors, adjusted, ...over }, d).result;
  it("keeps the other rows when factors have one category, no values, complete separation or too many values", () => {
    const r = go(["grp", "one", "perfect", "blank", "id"], ["grp", "one", "blank"]), notes = r.tables[0].notes!.join(" ");
    expect(row(r, "b")[4]).toMatch(/^\d/); expect(row(r, "b")[6]).toMatch(/^\d/);
    expect(notes).toContain("one because everyone is in the same category");
    expect(notes).toContain("perfect because its values separate");
    expect(notes).toContain("blank because there are no values");
    expect(notes).toContain("id because it has 120 different values");
  });
  it("names the factor that stops the adjusted model and keeps the crude results", () => {
    const r = go(["grp", "twin", "site"], ["grp", "twin", "site"]);
    expect(r.warnings[0].text).toMatch(/The adjusted model could not be fitted\. It can be fitted without grp, or without twin/);
    expect(row(r, "b").slice(4)).toEqual([expect.stringMatching(/^\d/), "", "Not estimable", ""]);
  });
  it("does not compare with another category when everyone in the reference has the same outcome", () => {
    const e: Dataset = { variables: [V("out", { type: "numeric" }), V("g"), V("h")], columns: [[...Array(10).fill(0), ...col((i) => i % 2)], [...Array(10).fill("A"), ...col((i) => (i % 3 ? "B" : "C"))], [...Array(10).fill("k"), ...col((i) => (i % 5 < 2 ? "k" : "m"))]] };
    const r = analyseFactors(e, { outcome: "out", factors: ["g", "h"], adjusted: ["g", "h"], conf: 0.95 });
    expect(F("g", r).levels.filter((l) => isRatio(l.crude) || isRatio(l.adjusted))).toEqual([]);
    expect(isRatio(L("h", "m", r).adjusted)).toBe(true);
    expect(r.model!.n).toBe(120);
  });
  it("warns about a tiny reference category and names a larger one", () => {
    const r = go(["site"], [], { references: { site: "Small" } });
    expect(r.warnings.map((w) => w.text).join(" ")).toMatch(/compared with "Small", which has only 5 people .* such as "(Big|Mid)"/);
  });
  it("warns when there are too few events for the model", () => {
    expect(run({ adjusted: all }, { variables: study.variables, columns: study.columns.map((c) => c.slice(0, 90)) }).warnings.some((w) => /events for each coefficient/.test(w.text))).toBe(true);
  });
});

describe("several yes/no variables in one table", () => {
  const d: Dataset = {
    variables: [V("red", { type: "numeric", label: "Redness", valueLabels: YN }), V("pain"), V("disc"), V("never", { type: "numeric" }), V("arm")],
    columns: [[1, 0, 1, null], ["Yes", "No", "Not examined", "Yes"], ["Cupped", "Normal", "Cupped", "Cupped"], [0, 0, 0, 0], ["a", "a", "b", "b"]],
  };
  it("has one row for each, out of those with an answer", () => {
    const t = runAnalysis("findings_table", { variables: ["red", "pain", "never"] }, d).result.tables[0];
    expect(t.rows).toEqual([["Redness", 3, "2 (66.7)"], ["pain", 3, "2 (66.7)"], ["never", 4, "0 (0.0)"]]);
  });
  it("splits by group, sorts, and counts the answer chosen", () => {
    const t = runAnalysis("findings_table", { variables: ["red", "disc"], by: "arm", counted: { disc: "Cupped" }, order: "frequency" }, d).result.tables[0];
    expect(t.rows).toEqual([["disc", 4, "3 (75.0)", "1 (50.0)", "2 (100.0)"], ["Redness", 3, "2 (66.7)", "1 (50.0)", "1 (100.0)"]]);
    expect(t.notes!.join(" ")).toContain("disc = Cupped");
  });
  it("asks which answer to count when a variable is not yes or no", () => {
    expect(() => runAnalysis("findings_table", { variables: ["disc"] }, d)).toThrow(/Choose which of its answers to count/);
    const f = METHOD_BY_ID.get("findings_table")!.fields.find((x) => x.key === "counted")!;
    expect(levelChoices(d, f, { variables: ["red", "pain", "disc"] }).map((x) => x.name)).toEqual(["disc"]);
  });
});

describe("reference categories and row percentages in the other methods", () => {
  it("a chosen reference category changes what a logistic model compares with", () => {
    const names = (references?: Record<string, string>) => runAnalysis("logistic_regression", { outcome: "y", predictors: ["region"], references }, study).result.tables[0].rows.map((r) => r[0]);
    expect(names()).toContain("region: East (vs Central)");
    expect(names({ region: "East" })).toContain("region: Central (vs East)");
  });
  it("drops choices left behind for a variable no longer chosen, and refuses a category that is not there", () => {
    expect(validateParams("associated_factors", { outcome: "y", factors: ["sex"], adjusted: ["sex", "region"], references: { region: "East" } }, study).params).toMatchObject({ factors: ["sex"], adjusted: ["sex"] });
    expect(() => validateParams("associated_factors", { outcome: "y", factors: ["sex"], references: { sex: "Other" } }, study)).toThrow(/not a value of sex/);
    expect(() => validateParams("associated_factors", { outcome: "y", factors: ["y"] }, study)).toThrow(/cannot also be one of the factors/);
  });
  it("Table 1 gives row percentages when asked, and saves nothing new when not", () => {
    const t = runAnalysis("table1", { variables: ["sex"], by: "y", percent: "row" }, study).result.tables[0];
    expect(t.rows.find((r) => String(r[0]).trim() === "Male")!.slice(1)).toEqual(["145", "93 (64.1%)", "52 (35.9%)"]);
    expect(validateParams("table1", { variables: ["sex"], by: "y" }, study).params).not.toHaveProperty("percent");
  });
});

describe("the tables elsewhere", () => {
  const r = run({ adjusted: ["sex"] }), fmt = (c: Parameters<typeof formatCell>[0], k: string | undefined) => formatCell(c, k, DEFAULT_REPORT);
  it("keeps categories indented in Word, and leaves empty cells off a phone card", () => {
    expect(tableHtml(r.tables[0], DEFAULT_REPORT)).toContain('<td style="padding-left:12pt">Male</td>');
    const card = stackRows(r.tables[0], fmt).find((c) => c.heading === "Sex")!;
    expect(card.items.map((i) => i.label)).toEqual(["n", "Crude p", "Adjusted p"]);
    expect(stackRows(r.tables[0], fmt).map((c) => c.heading)).toContain("Sex: Male");
    expect(resultToCsv(r)).toContain("Factors associated with Dry eye");
  });
  it("starts from a planned analysis or the protocol's roles", () => {
    expect(prefillParams("associated_factors", "y", "sex")).toEqual({ outcome: "y", factors: ["sex"] });
    expect(rolePrefill("associated_factors", { outcome: "y", exposures: ["sex"], covariates: ["age"] })).toEqual({ outcome: "y", factors: ["sex", "age"], adjustRule: "protocol", adjusted: ["sex", "age"] });
  });
  it("writes the chosen reference category into the Python script", () => {
    const py = (method: string, params: Record<string, unknown>) => pythonScript({ datasetName: "d", versionNo: 1, checksum: "c", csvName: "d.csv", variables: study.variables, method, params });
    expect(py("logistic_regression", { outcome: "y", event: "1", predictors: ["region", "smoker"], references: { region: "East", smoker: "1" } })).toMatch(/Treatment\(reference=\\"East\\"\)\) \+ C\(Q\(\\"smoker\\"\), Treatment\(reference=1\)\)/);
    expect(py("associated_factors", { outcome: "y", event: "1", factors: all, adjusted: ["sex"], references: { region: "East" } })).toContain('references = {"region": "East"}');
  });
});
