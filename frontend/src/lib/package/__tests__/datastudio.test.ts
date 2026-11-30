import { describe, expect, it, vi } from "vitest";
import { collectDataStudio, type Db } from "../datastudio";
import type { Dataset } from "@/lib/datastudio/types";

const DS = "d1";
const dataset: Dataset = {
  variables: [{ name: "age", type: "numeric", measure: "scale" }, { name: "sex", type: "string", measure: "nominal" }],
  columns: [[30, 41], ["F", "M"]],
};
const result = { method: "describe", title: "Age summary", methodsText: "", n: { used: 2, excluded: 0, total: 2 }, tables: [{ title: "Summary", columns: ["Variable", "Mean"], rows: [["age", 35.5]] }], assumptions: [], warnings: [], charts: [] };

function fakeDb(t: { datasets?: unknown[]; analyses?: unknown[]; versions?: unknown[] }): Db {
  return {
    from: (table: string) => {
      const data = table === "ds_datasets" ? t.datasets ?? [] : table === "ds_analyses" ? t.analyses ?? [] : table === "ds_versions" ? t.versions ?? [] : [];
      const c: Record<string, unknown> = {};
      for (const m of ["select", "eq", "is", "in", "order", "limit"]) c[m] = () => c;
      c.then = (res: (v: unknown) => unknown) => res({ data, error: null });
      return c;
    },
  };
}

const base = {
  datasets: [{ id: DS, name: "Baseline data", current_version_id: "v2" }],
  versions: [
    { id: "v1", dataset_id: DS, version_no: 1, checksum: "a".repeat(64), operations: [], storage_path: "p1" },
    { id: "v2", dataset_id: DS, version_no: 2, checksum: "b".repeat(64), operations: [], storage_path: "p2" },
  ],
  analyses: [{ id: "a1", dataset_id: DS, version_id: "v1", method: "describe", title: "Age summary", config: { variables: ["age"] }, result }],
};

const run = (over: Partial<Parameters<typeof collectDataStudio>[0]> & { db?: Db } = {}) => {
  const record = vi.fn(async () => undefined);
  const loadData = vi.fn(async () => dataset);
  return collectDataStudio({ db: fakeDb(base), studyId: "s", includeData: false, exports: ["csv", "python"], loadData, record, ...over }).then((r) => ({ ...r, record, loadData }));
};

describe("collectDataStudio", () => {
  it("returns nothing when the study has no datasets", async () => {
    const r = await run({ db: fakeDb({}) });
    expect(r.entries).toEqual([]);
  });

  it("includes result tables and a script, but no data, by default", async () => {
    const r = await run();
    expect(r.entries.map((e) => e.path)).toEqual(["analyses/01_Age_summary.csv", "analyses/01_Age_summary.py"]);
    expect(r.loadData).not.toHaveBeenCalled();
    expect(r.notes.join(" ")).toMatch(/Datasets were not included/);
    expect(r.notes.join(" ")).toMatch(/next to the script/);
    const csv = r.entries[0].data as string;
    expect(csv).toContain("Mean");
    expect(csv).not.toContain("F,M");
  });

  it("includes the dataset versions analyses used, and points scripts at them, when asked", async () => {
    const r = await run({ includeData: true });
    const paths = r.entries.map((e) => e.path);
    expect(paths).toContain("data/Baseline_data_v1.csv");
    expect(paths).toContain("data/Baseline_data_v2.csv");
    expect(paths).toContain("data/Baseline_data_v1_dictionary.csv");
    const py = r.entries.find((e) => e.path.endsWith(".py"))!.data as string;
    expect(py).toContain("../data/Baseline_data_v1.csv");
    expect(r.record).toHaveBeenCalledWith("csv", "package datasets");
  });

  it("leaves out scripts when the plan has no Python export, and says so", async () => {
    const r = await run({ exports: ["csv"] });
    expect(r.entries.map((e) => e.path)).toEqual(["analyses/01_Age_summary.csv"]);
    expect(r.notes.join(" ")).toMatch(/Python scripts were not included/);
    expect(r.record).not.toHaveBeenCalledWith("python", expect.anything());
  });

  it("leaves out datasets when the plan has no CSV export", async () => {
    const r = await run({ includeData: true, exports: [] });
    expect(r.entries).toEqual([]);
    expect(r.notes.join(" ")).toMatch(/CSV export is not part/);
  });

  it("skips a version that cannot be read and keeps going", async () => {
    const loadData = vi.fn().mockRejectedValueOnce(new Error("x")).mockResolvedValue(dataset);
    const r = await run({ includeData: true, loadData });
    expect(r.notes.join(" ")).toMatch(/version 1 could not be read/);
    expect(r.entries.map((e) => e.path)).toContain("data/Baseline_data_v2.csv");
  });

  it("ignores analyses without a result and analyses of deleted datasets", async () => {
    const db = fakeDb({ ...base, analyses: [{ ...base.analyses[0], result: null }, { ...base.analyses[0], id: "a2", dataset_id: "gone" }] });
    const r = await run({ db });
    expect(r.entries).toEqual([]);
    expect(r.notes.join(" ")).toMatch(/No saved analyses/);
  });

  it("keeps every other file when one script cannot be written", async () => {
    const db = fakeDb({ ...base, analyses: [{ ...base.analyses[0], config: {} }, { ...base.analyses[0], id: "a2", title: "Second", config: { variables: ["age"] } }] });
    const r = await run({ db });
    const paths = r.entries.map((e) => e.path);
    expect(paths).toContain("analyses/01_Age_summary.csv");
    expect(paths).toContain("analyses/02_Second.py");
    expect(paths).not.toContain("analyses/01_Age_summary.py");
    expect(r.notes.join(" ")).toMatch(/could not be written for "Age summary"/);
  });

  it("records metering once per kind of export", async () => {
    const r = await run({ includeData: true });
    expect(r.record.mock.calls.map((c) => (c as unknown[])[0])).toEqual(["csv", "csv", "python"]);
  });
});
