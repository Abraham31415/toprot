import { describe, expect, it } from "vitest";
import { columnFate, mappingChanges, roleColumns, rolePrefill, type ProtocolVar } from "../protocol-vars";
import type { Operation } from "../transform";

describe("columnFate", () => {
  it("follows renames, chains and deletions back to the saved columns", () => {
    const ops: Operation[] = [
      { op: "rename", from: "age", to: "age_years" },
      { op: "rename", from: "age_years", to: "age_y" },
      { op: "delete_columns", names: ["notes"] },
      { op: "compute", name: "bmi", expr: "wt / ht ^ 2" },
      { op: "rename", from: "bmi", to: "bmi_kg_m2" },
    ];
    const f = columnFate(ops);
    expect(f.get("age")).toBe("age_y");
    expect(f.get("notes")).toBeNull();
    expect(f.has("wt")).toBe(false);
  });
  it("does not confuse a new column with an old one of the same name", () => {
    const f = columnFate([{ op: "rename", from: "a", to: "b" }, { op: "rename", from: "c", to: "a" }, { op: "delete_columns", names: ["a"] }]);
    expect(f.get("a")).toBe("b");
    expect(f.get("c")).toBeNull();
  });
  it("leaves a column renamed back to its name unchanged", () => {
    expect(columnFate([{ op: "rename", from: "a", to: "x" }, { op: "rename", from: "x", to: "a" }]).has("a")).toBe(false);
  });
});

describe("mappingChanges", () => {
  it("moves links to renamed columns and removes links to deleted ones", () => {
    const links = [{ slug: "age", column: "age" }, { slug: "sex", column: "sex" }, { slug: "va", column: "va" }];
    const r = mappingChanges(links, [{ op: "rename", from: "age", to: "age_years" }, { op: "delete_columns", names: ["sex"] }]);
    expect(r).toEqual({ move: [{ slug: "age", column: "age_years" }], remove: ["sex"] });
  });
});

describe("roles", () => {
  const vars: ProtocolVar[] = [
    { slug: "vi", name: "Visual impairment", type: "binary", role: "outcome" },
    { slug: "dm", name: "Diabetes", type: "binary", role: "exposure" },
    { slug: "age", name: "Age", type: "continuous", role: "covariate" },
    { slug: "id", name: "ID", type: "text", role: "identifier" },
  ];
  const links = [{ slug: "vi", column: "vi" }, { slug: "dm", column: "diabetes" }, { slug: "age", column: "age" }, { slug: "id", column: "gone" }];
  const roles = roleColumns(vars, links, ["vi", "diabetes", "age"]);
  it("finds this dataset's columns for each role", () => {
    expect(roles).toEqual({ outcome: "vi", exposures: ["diabetes"], covariates: ["age"] });
    expect(roleColumns([...vars, { slug: "x", name: "X", type: "binary", role: "outcome" }], [...links, { slug: "x", column: "x" }], ["vi", "x"]).outcome).toBeNull();
  });
  it("fills models with exposures and covariates, and other methods with outcome and exposure", () => {
    expect(rolePrefill("logistic_regression", roles)).toEqual({ outcome: "vi", predictors: ["diabetes", "age"] });
    expect(rolePrefill("crosstab", roles)).toEqual({ row: "diabetes", col: "vi" });
    expect(rolePrefill("crosstab", { outcome: null, exposures: ["diabetes"], covariates: [] })).toEqual({});
  });
});
