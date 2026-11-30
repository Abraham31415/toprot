import { describe, expect, it } from "vitest";
import { consistencyReport, type ConsistencyInput } from "../report";

const S = "11111111-1111-4111-8111-111111111111";
const base = (over: Partial<ConsistencyInput> = {}): ConsistencyInput => ({
  studyId: S,
  protocol: {
    version: 2, status: "registered", design: "Cross-sectional", sampleSize: 200, significance: 0.05,
    statisticalMethods: "Logistic regression for the association between exposure and outcome; chi-square tests for categorical variables.",
    primaryAnalysis: "Adjusted odds ratio from logistic regression.",
    variables: [
      { name: "Age", slug: "age", type: "continuous", role: "covariate" },
      { name: "Smoking", slug: "smoking", type: "binary", role: "exposure" },
      { name: "Cataract", slug: "cataract", type: "binary", role: "outcome" },
      { name: "Record ID", slug: "record_id", type: "text", role: "identifier" },
    ],
  },
  datasets: [{ id: "d1", name: "Survey", rows: 240, variables: [{ name: "age", type: "numeric" }, { name: "Smoking", type: "numeric" }, { name: "cataract", type: "numeric" }] }],
  analyses: [{ method: "logistic_regression", conf: 0.95, dataset: "d1" }, { method: "crosstab", conf: 0.95, dataset: "d1" }],
  manuscripts: [{ id: "m1", title: "Paper", citedIds: ["r1"] }],
  referenceIds: ["r1"],
  checklists: [{ id: "strobe", name: "STROBE", total: 22, reported: 20, notApplicable: 2, unsure: 0 }],
  ...over,
});
const ids = (i: ConsistencyInput) => consistencyReport(i).map((f) => f.id);

describe("consistency report", () => {
  it("finds nothing to flag when protocol, data, analyses, manuscript and checklist agree", () => {
    expect(consistencyReport(base())).toEqual([]);
  });

  it("never gives a score or percentage, only findings", () => {
    const r = consistencyReport(base({ protocol: null, datasets: [], analyses: [] }));
    expect(Array.isArray(r)).toBe(true);
    for (const f of r) {
      expect(Object.keys(f).sort()).toEqual(expect.arrayContaining(["area", "detail", "id", "severity", "title"]));
      expect(`${f.title} ${f.detail}`).not.toMatch(/\bscore\b|\d+\s?%\s*(complete|consistent)/i);
      expect(`${f.title} ${f.detail}`).not.toContain("—");
    }
  });

  it("flags protocol variables missing from the data, ignoring identifiers, and type mismatches", () => {
    const r = consistencyReport(base({ datasets: [{ id: "d1", name: "Survey", rows: 240, variables: [{ name: "age", type: "string" }, { name: "cataract", type: "numeric" }] }] }));
    const missing = r.find((f) => f.id === "vars-missing")!;
    expect(missing.detail).toContain("Smoking");
    expect(missing.detail).not.toContain("Record ID");
    expect(r.find((f) => f.id === "vars-type")!.detail).toContain("Age (continuous in the protocol, string in \"Survey\")");
  });

  it("uses an explicit mapping in place of name matching", () => {
    const d = [{ id: "d1", name: "Survey", rows: 240, variables: [{ name: "age", type: "numeric" as const }, { name: "smk_now", type: "numeric" as const }, { name: "cataract", type: "numeric" as const }] }];
    expect(ids(base({ datasets: d }))).toContain("vars-missing");
    expect(ids(base({ datasets: d, mappings: [{ slug: "smoking", datasetId: "d1", column: "smk_now" }] }))).not.toContain("vars-missing");
  });

  it("compares the data with the planned sample size", () => {
    const r = consistencyReport(base({ datasets: [{ ...base().datasets[0], rows: 150 }] }));
    expect(r.find((f) => f.id === "below-sample-size")!.detail).toContain("150 rows; the protocol planned 200");
  });

  it("flags planned methods with no saved analysis, and a different confidence level", () => {
    const r = consistencyReport(base({ analyses: [{ method: "crosstab", conf: 0.9, dataset: "d1" }] }));
    expect(r.find((f) => f.id === "plan-not-run")!.detail).toContain("logistic regression");
    expect(r.find((f) => f.id === "conf-level")!.detail).toContain("90%");
  });

  it("flags citations to deleted references as issues and uncited references as information", () => {
    const r = consistencyReport(base({ manuscripts: [{ id: "m1", title: "Paper", citedIds: ["gone"] }], referenceIds: ["r1", "r2"] }));
    expect(r[0]).toMatchObject({ id: "ms-missing-refs-m1", severity: "issue", href: `/studies/${S}/writing/m1` });
    expect(r.find((f) => f.id === "uncited-refs")!.title).toBe("2 saved references not cited in any manuscript");
  });

  it("lists open checklist items and a draft protocol under manuscripts", () => {
    const r = consistencyReport(base({ checklists: [{ id: "strobe", name: "STROBE", total: 22, reported: 15, notApplicable: 2, unsure: 3 }], protocol: { ...base().protocol!, status: "draft" } }));
    expect(r.find((f) => f.id === "checklist-strobe")!.title).toBe("STROBE: 5 items not yet marked as reported");
    expect(r.find((f) => f.id === "protocol-not-locked")!.severity).toBe("info");
  });

  it("orders issues first, then checks, then information", () => {
    const r = consistencyReport(base({ protocol: { ...base().protocol!, status: "draft", sampleSize: null }, manuscripts: [{ id: "m1", title: "P", citedIds: ["x"] }] }));
    const sev = r.map((f) => f.severity);
    expect(sev).toEqual([...sev].sort((a, b) => ["issue", "check", "info"].indexOf(a) - ["issue", "check", "info"].indexOf(b)));
    expect(sev[0]).toBe("issue");
  });
});
