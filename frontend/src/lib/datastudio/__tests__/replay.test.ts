import { describe, expect, it } from "vitest";
import { isFormBase, replayCleaning, stepsSinceBase } from "../replay";
import { appendDatasets, mergeDatasets, roundSuffix, type Operation } from "../transform";
import type { Dataset, Variable } from "../types";

const v = (name: string, type: Variable["type"] = "numeric"): Variable => ({ name, type, measure: type === "numeric" ? "scale" : "nominal", role: "none" });
const ds = (rows: [number, number, string][]): Dataset => ({
  variables: [v("record_id"), v("age"), v("sex", "string")],
  columns: [rows.map((r) => r[0]), rows.map((r) => r[1]), rows.map((r) => r[2])],
});

const oldBase = ds([[1, 30, "M"], [2, 999, "f"], [3, 41, "F"]]);
// Record 2 was voided, and records 4 and 5 came in.
const newBase = ds([[1, 30, "M"], [3, 41, "F"], [4, 52, "m"], [5, 999, "F"]]);

describe("replayCleaning", () => {
  it("applies whole-variable steps again and moves cell edits to the same records", () => {
    const ops: Operation[] = [
      { op: "replace", name: "age", find: 999, replace: null },
      { op: "text_clean", name: "sex", trim: true, case: "upper" },
      { op: "set_cells", edits: [{ row: 2, name: "age", value: 42 }, { row: 1, name: "sex", value: "F" }] },
      { op: "compute", name: "old", expr: "age >= 50" },
    ];
    const r = replayCleaning(oldBase, newBase, ops);
    const col = (n: string) => r.dataset.columns[r.dataset.variables.findIndex((x) => x.name === n)];
    expect(col("record_id")).toEqual([1, 3, 4, 5]);
    expect(col("age")).toEqual([30, 42, 52, null]);
    expect(col("sex")).toEqual(["M", "F", "M", "F"]);
    expect(col("old")).toEqual([0, 0, 1, null]);
    // The edit to record 2, which is no longer in the responses, is dropped; the edit to record 3 now names its new row.
    expect(r.operations[2]).toEqual({ op: "set_cells", edits: [{ row: 1, name: "age", value: 42 }] });
  });

  it("keeps edits made after a sort on the right records", () => {
    const ops: Operation[] = [{ op: "sort", by: [{ name: "age", desc: true }] }, { op: "set_cells", edits: [{ row: 0, name: "sex", value: "X" }] }];
    // In the old data the oldest (999) is record 2, which is gone: nothing to edit.
    expect(replayCleaning(oldBase, newBase, ops).operations).toHaveLength(1);
    const ops2: Operation[] = [{ op: "sort", by: [{ name: "age", desc: false }] }, { op: "set_cells", edits: [{ row: 0, name: "sex", value: "X" }] }];
    const r = replayCleaning(oldBase, newBase, ops2);
    const i = r.dataset.columns[0].indexOf(1);
    expect(r.dataset.columns[2][i]).toBe("X");
  });

  it("moves deleted rows to the same records and follows a renamed record number", () => {
    const ops: Operation[] = [{ op: "rename", from: "record_id", to: "rid" }, { op: "delete_rows", rows: [0] }];
    const r = replayCleaning(oldBase, newBase, ops);
    expect(r.dataset.columns[0]).toEqual([3, 4, 5]);
  });

  it("refuses steps it cannot place, naming the step", () => {
    expect(() => replayCleaning(oldBase, newBase, [{ op: "insert_rows", at: 1, count: 1 }])).toThrow(/Step 1 \(Insert rows\)/);
    expect(() => replayCleaning(oldBase, newBase, [{ op: "delete_columns", names: ["record_id"] }, { op: "delete_rows", rows: [0] }])).toThrow(/record number variable was removed/);
    expect(() => replayCleaning(oldBase, newBase, [{ op: "rename", from: "agee", to: "x" }])).toThrow(/Step 1/);
  });
});

describe("stepsSinceBase", () => {
  const ver = (id: string, operations: Operation[], change_description: string, import_report: unknown = null) => ({ id, operations, change_description, import_report });
  const clean: Operation[] = [{ op: "replace", name: "age", find: 999, replace: null }];
  const more: Operation[] = [{ op: "sort", by: [{ name: "age", desc: false }] }];
  it("collects the steps since the last rebuild, oldest first", () => {
    const chain = [ver("v3", more, "Sorted"), ver("v2", clean, "Cleaned"), ver("v1", [], "4 responses from the form \"S\" (questionnaire version 1).")];
    const r = stepsSinceBase(chain);
    expect(r.base?.id).toBe("v1");
    expect(r.steps).toEqual([...clean, ...more]);
  });
  it("recognises a rebuild by its import report, and stops at a restore", () => {
    expect(isFormBase({ operations: [], change_description: "anything", import_report: { source: "form" } })).toBe(true);
    expect(stepsSinceBase([ver("v3", clean, "x"), ver("v2", [], "Restored version 1"), ver("v1", [], "1 response from the form \"S\".")]).steps).toBeNull();
    expect(stepsSinceBase([ver("v1", [], "Imported from a.csv")]).steps).toBeNull();
  });
});

describe("rounds", () => {
  const base = ds([[1, 30, "M"], [2, 40, "F"]]);
  const follow = ds([[1, 31, "M"], [2, 41, "F"]]);
  it("names a round as a variable suffix", () => {
    expect(roundSuffix("6-month follow-up")).toBe("_6_month_follow_up");
    expect(roundSuffix("  ")).toBe("_round2");
  });
  it("merges a later round with its variables named after it", () => {
    const r = mergeDatasets(base, follow, ["record_id"], "left", roundSuffix("Follow-up")).dataset;
    expect(r.variables.map((x) => x.name)).toEqual(["record_id", "age", "sex", "age_follow_up", "sex_follow_up"]);
    expect(r.columns[3]).toEqual([31, 41]);
    expect(() => mergeDatasets(base, follow, ["record_id"], "left")).toThrow(/Rename one first/);
  });
  it("stacks rounds with a round variable", () => {
    const r = appendDatasets(base, follow, { a: "Baseline", b: "Follow-up" }).dataset;
    expect(r.variables[0].name).toBe("round");
    expect(r.columns[0]).toEqual(["Baseline", "Baseline", "Follow-up", "Follow-up"]);
  });
});
