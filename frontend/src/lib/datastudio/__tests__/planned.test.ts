import { describe, expect, it } from "vitest";
import { METHOD_BY_ID, METHODS } from "../engine/registry";
import { validateParams } from "../engine/params";
import { methodIdOf, newestOfEach, plannedItems, prefillParams, sameAnalysis, stableJson } from "../planned";
import { cleanAnalysisPlan, PLANNED_METHODS } from "@/lib/protocol/objective-links";
import type { Dataset } from "../types";

const OBJ = "11111111-1111-4111-8111-111111111111";

describe("methodIdOf", () => {
  it("uses a saved method id, then the method's own name, then the older suggestions", () => {
    expect(methodIdOf({ method: "anything", method_id: "cox" })).toBe("cox");
    expect(methodIdOf({ method: "Binary logistic regression" })).toBe("logistic_regression");
    expect(methodIdOf({ method: "  logistic regression " })).toBe("logistic_regression");
    expect(methodIdOf({ method: "Thematic analysis" })).toBeNull();
    expect(methodIdOf({ method: "", method_id: "not_a_method" })).toBeNull();
  });
  it("maps every older suggestion except thematic analysis", () => {
    for (const m of PLANNED_METHODS) expect(methodIdOf({ method: m }) !== null, m).toBe(m !== "Thematic analysis");
  });
});

describe("prefillParams", () => {
  it("only sets fields the method has", () => {
    for (const m of METHODS) {
      const keys = new Set(m.fields.map((f) => f.key));
      for (const k of Object.keys(prefillParams(m.id, "y", "x"))) expect(keys.has(k), `${m.id}.${k}`).toBe(true);
    }
  });
  it("fills outcome and exposure in the right places", () => {
    expect(prefillParams("crosstab", "vi", "dm")).toEqual({ row: "dm", col: "vi" });
    expect(prefillParams("logistic_regression", "vi", "dm")).toEqual({ outcome: "vi", predictors: ["dm"] });
    expect(prefillParams("ttest_ind", "iop", null)).toEqual({ outcome: "iop" });
    expect(prefillParams("describe", "age", null)).toEqual({ variables: ["age"] });
  });
  it("gives inputs the analysis form accepts", () => {
    const d: Dataset = {
      variables: [{ name: "vi", type: "numeric", measure: "nominal", role: "none" }, { name: "dm", type: "numeric", measure: "nominal", role: "none" }],
      columns: [[0, 1, 0, 1, 1, 0], [1, 1, 0, 0, 1, 0]],
    } as unknown as Dataset;
    expect(() => validateParams("logistic_regression", prefillParams("logistic_regression", "vi", "dm"), d)).not.toThrow();
    expect(() => validateParams("crosstab", prefillParams("crosstab", "vi", "dm"), d)).not.toThrow();
  });
});

describe("re-runs", () => {
  const base = { dataset_id: "d", method: "crosstab", config: { row: "a", col: "b" } };
  it("treats the same settings in another key order as the same analysis", () => {
    expect(stableJson({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe(stableJson({ a: [2, { c: 2, d: 1 }], b: 1 }));
    expect(sameAnalysis(base, { ...base, config: { col: "b", row: "a" } })).toBe(true);
    expect(sameAnalysis(base, { ...base, config: { row: "a", col: "c" } })).toBe(false);
    expect(sameAnalysis(base, { ...base, dataset_id: "e" })).toBe(false);
  });
  it("keeps the newest run of each analysis and its objective link", () => {
    const rows = [
      { id: "1", ...base, created_at: "2026-01-01", objective_ref: OBJ },
      { id: "2", ...base, created_at: "2026-02-01", objective_ref: null },
      { id: "3", ...base, method: "describe", created_at: "2026-01-15", objective_ref: null },
    ];
    const kept = newestOfEach(rows);
    expect(kept.map((r) => r.id)).toEqual(["2", "3"]);
    expect(kept[0].objective_ref).toBe(OBJ);
    expect(kept[1].objective_ref).toBeNull();
  });
});

describe("plannedItems", () => {
  const plan = cleanAnalysisPlan([
    { objective_ref: OBJ, outcome: "visual_impairment", exposure: "diabetes", method: "Logistic regression" },
    { objective_ref: OBJ, outcome: "age", exposure: "", method: "Descriptive statistics", method_id: "describe" },
    { objective_ref: OBJ, outcome: "missing_var", exposure: "", method: "t-test" },
    { objective_ref: OBJ, outcome: "", exposure: "", method: "Thematic analysis" },
  ]);
  const common = { plan, columns: ["vi", "diabetes", "age"], mappings: [{ slug: "visual_impairment", column: "vi" }, { slug: "age", column: "gone" }], variableNames: { visual_impairment: "Visual impairment" } };

  it("finds columns through links or names and gives each row its state", () => {
    const items = plannedItems({ ...common, analyses: [], currentVersionId: "v2" });
    expect(items.map((i) => i.state)).toEqual(["not_run", "not_run", "not_in_dataset", "no_method"]);
    expect(items[0]).toMatchObject({ methodId: "logistic_regression", outcomeColumn: "vi", exposureColumn: "diabetes", outcomeName: "Visual impairment", exposureName: "diabetes" });
    // A link to a column the dataset no longer has falls back to a column of the variable's own name.
    expect(items[1].outcomeColumn).toBe("age");
  });

  it("is done when a result of the current version answers it, and out of date on an older one", () => {
    const res = (id: string, version_id: string, created_at: string) => ({ id, method: "logistic_regression", config: { outcome: "vi", predictors: ["diabetes"] }, version_id, created_at, objective_ref: OBJ });
    expect(plannedItems({ ...common, analyses: [res("a", "v1", "2026-01-01")], currentVersionId: "v2" })[0]).toMatchObject({ state: "out_of_date", result: { id: "a" } });
    expect(plannedItems({ ...common, analyses: [res("a", "v1", "2026-01-01"), res("b", "v2", "2026-02-01")], currentVersionId: "v2" })[0]).toMatchObject({ state: "done", result: { id: "b" } });
    // A result for another objective, or of another outcome, does not count.
    expect(plannedItems({ ...common, analyses: [{ ...res("c", "v2", "2026-02-01"), objective_ref: null }], currentVersionId: "v2" })[0].state).toBe("not_run");
    expect(plannedItems({ ...common, analyses: [{ ...res("d", "v2", "2026-02-01"), config: { outcome: "age", predictors: ["diabetes"] } }], currentVersionId: "v2" })[0].state).toBe("not_run");
  });

  it("names a Data Studio method for every label", () => {
    for (const m of METHODS) expect(METHOD_BY_ID.get(methodIdOf({ method: m.label })!)?.id).toBe(m.id);
  });
});

describe("cleanAnalysisPlan", () => {
  it("keeps a well-formed method id and drops a bad one", () => {
    expect(cleanAnalysisPlan([{ method: "Cox", method_id: "cox" }])[0].method_id).toBe("cox");
    expect(cleanAnalysisPlan([{ method: "Cox", method_id: "DROP TABLE" }])[0]).not.toHaveProperty("method_id");
  });
});
