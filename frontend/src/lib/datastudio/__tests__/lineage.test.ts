import { describe, expect, it } from "vitest";
import { buildLineage, compareDatasets, validateAgainstProtocol, type LineageVersion, type ProtocolVariable } from "../lineage";
import type { Dataset } from "../types";

const v1: Dataset = {
  variables: [
    { name: "id", type: "numeric", measure: "nominal", role: "id" },
    { name: "age", type: "numeric", measure: "scale" },
    { name: "sex", type: "string", measure: "nominal" },
  ],
  columns: [[1, 2, 3, 4], [30, 40, null, 50], ["M", "F", "F", "M"]],
};
const v2: Dataset = {
  variables: [
    { name: "id", type: "numeric", measure: "nominal", role: "id" },
    { name: "age", type: "numeric", measure: "scale" },
    { name: "sex", type: "numeric", measure: "nominal" },
    { name: "bmi", type: "numeric", measure: "scale" },
  ],
  columns: [[1, 2, 3, 5], [30, 41, 35, 60], [1, 2, 2, 1], [20, 21, 22, 23]],
};

describe("comparing two versions", () => {
  it("reports columns added, removed and retyped, and matches rows on the ID column", () => {
    const d = compareDatasets(v1, v2);
    expect(d).toMatchObject({ rowsA: 4, rowsB: 4, added: ["bmi"], removed: [], typeChanged: [{ name: "sex", from: "string", to: "numeric" }], key: "id", rowsAdded: 1, rowsRemoved: 1, rowsChanged: 3 });
    const age = d.columns.find((c) => c.name === "age")!;
    expect(age).toMatchObject({ missingA: 1, missingB: 0, distinctA: 3, distinctB: 4, cellsChanged: 2 });
    expect(age.meanA).toBeCloseTo(40, 10);
    expect(age.meanB).toBeCloseTo(41.5, 10);
    expect(d.columns.find((c) => c.name === "sex")!.cellsChanged).toBe(3);
  });

  it("does not match rows when no key is unique and complete", () => {
    const dup: Dataset = { variables: v1.variables, columns: [[1, 1, 3, 4], v1.columns[1], v1.columns[2]] };
    const d = compareDatasets(dup, v2);
    expect(d).toMatchObject({ key: null, rowsAdded: null, rowsRemoved: null, rowsChanged: null });
    expect(d.columns.every((c) => c.cellsChanged === null)).toBe(true);
  });

  it("uses a key the researcher names", () => {
    const d = compareDatasets(v1, v1, "sex");
    expect(d.key).toBeNull();
    expect(compareDatasets(v1, v1, "age").key).toBeNull();
    expect(compareDatasets(v1, v1, "id")).toMatchObject({ key: "id", rowsAdded: 0, rowsRemoved: 0, rowsChanged: 0 });
  });
});

describe("validating a version against the protocol", () => {
  const data: Dataset = {
    variables: [
      { name: "age", type: "numeric", measure: "scale", validMin: 18, validMax: 90 },
      { name: "smoker", type: "string", measure: "nominal" },
      { name: "visit", type: "string", measure: "nominal" },
      { name: "stage", type: "numeric", measure: "ordinal", missingCodes: [-99] },
      { name: "empty", type: "numeric", measure: "scale" },
    ],
    columns: [[17, 40, 95, null], ["yes", "no", "maybe", "no"], ["2024-01-02", "02/01/2024", "2024-03-04", null], [1, 2, 7, -99], [null, null, null, null]],
  };
  const vars: ProtocolVariable[] = [
    { slug: "age", name: "Age", type: "continuous", role: "covariate" },
    { slug: "smoker", name: "Smoker", type: "binary", role: "exposure" },
    { slug: "visit", name: "Visit date", type: "date", role: "other" },
    { slug: "stage", name: "Stage", type: "ordinal", role: "covariate", valueLabels: { "1": "I", "2": "II", "3": "III" } },
    { slug: "sex", name: "Sex", type: "binary", role: "covariate" },
    { slug: "weight", name: "Weight", type: "continuous", role: "covariate" },
    { slug: "notes", name: "Notes", type: "text", role: "other" },
  ];
  const maps = [
    { slug: "age", column: "age" }, { slug: "smoker", column: "smoker" }, { slug: "visit", column: "visit" }, { slug: "stage", column: "stage" },
    { slug: "sex", column: "gone" }, { slug: "weight", column: "empty" }, { slug: "notes", column: "age" },
  ];
  const v = validateAgainstProtocol(vars, maps, data);
  const row = (s: string) => v.rows.find((r) => r.slug === s)!;

  it("counts values outside the column's valid range and missing values", () => {
    expect(row("age")).toMatchObject({ status: "check", missing: 1, n: 4 });
    expect(row("age").notes).toEqual(["1 value missing (25.0%).", "2 values outside the valid range set for the column (18 to 90)."]);
  });
  it("flags a binary variable with more than two values", () => {
    expect(row("smoker").status).toBe("issue");
    expect(row("smoker").notes).toContain("A binary variable should have two values; this column has 3.");
  });
  it("flags values not written as dates", () => expect(row("visit").notes).toContain("1 value not written as a date (YYYY-MM-DD)."));
  it("flags codes the protocol does not define, treating declared missing codes as missing", () => {
    expect(row("stage")).toMatchObject({ status: "check", missing: 1 });
    expect(row("stage").notes).toContain('1 value not among the protocol\'s codes: "7".');
  });
  it("flags a missing column, an all-missing column and a type mismatch", () => {
    expect(row("sex")).toMatchObject({ status: "issue", notes: ['Column "gone" is not in this version.'] });
    expect(row("weight")).toMatchObject({ status: "issue", notes: ["Every value is missing."] });
    expect(row("notes").notes[0]).toBe("The protocol defines a text variable, but the column holds numeric values.");
  });
  it("lists protocol variables with no link", () => {
    expect(validateAgainstProtocol(vars, [{ slug: "age", column: "age" }], data).unmapped.map((u) => u.slug)).toEqual(["smoker", "visit", "stage", "sex", "weight", "notes"]);
  });
});

describe("building the lineage", () => {
  const ver = (id: string, datasetId: string, versionNo: number, parentId: string | null = null): LineageVersion => ({ id, datasetId, versionNo, parentId, description: "", createdAt: "2026-12-01T00:00:00Z", rows: 1, cols: 1 });
  it("lists the dataset's versions newest first with links in and out", () => {
    const own = [ver("a1", "A", 1), ver("a2", "A", 2, "a1")];
    const others = [ver("b1", "B", 1), ver("c1", "C", 1)];
    const links = [
      { id: "l1", sourceVersionId: "b1", targetVersionId: "a2", relation: "merged_from", note: "" },
      { id: "l2", sourceVersionId: "a1", targetVersionId: "c1", relation: "subset_of", note: "adults" },
      { id: "l3", sourceVersionId: "gone", targetVersionId: "a1", relation: "derived_from", note: "" },
    ];
    const e = buildLineage("A", own, links, others);
    expect(e.map((x) => x.id)).toEqual(["a2", "a1"]);
    expect(e[0].from.map((f) => f.version?.id)).toEqual(["b1"]);
    expect(e[1].to.map((t) => t.version?.id)).toEqual(["c1"]);
    expect(e[1].from[0].version).toBeNull();
  });
});
