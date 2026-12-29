import { describe, expect, it } from "vitest";
import { findLinkedTables, linkedAnalysisIds, linkedTableNode } from "../linked-table";
import { validateDoc, DocError } from "../doc";
import { consistencyReport } from "@/lib/consistency/report";

const A = "44444444-4444-4444-8444-444444444444";
const source = { title: "Table 2", columns: ["Group", "n", "Mean", "p"], rows: [["A", 12, 3.14159, 0.0004], ["B", 10, null, 0.2]], kinds: ["text", "int", "num", "p"] };
const fmt = (v: string | number | null, k?: string) => (v === null ? "-" : typeof v === "string" ? v : k === "p" ? (v < 0.001 ? "<0.001" : v.toFixed(3)) : k === "int" ? String(v) : v.toFixed(2));

describe("linked tables", () => {
  it("copy a Data Studio table into a manuscript table with its source, formatted by the given style", () => {
    const node = linkedTableNode(source, { analysisId: A, tableIndex: 1 }, fmt);
    expect(node.attrs).toEqual({ linkedAnalysis: A, linkedTable: 1, linkedHash: expect.stringMatching(/^[0-9a-f]{8}$/) });
    const texts = node.content!.map((r) => r.content!.map((c) => c.content![0].content?.[0]?.text ?? ""));
    expect(texts).toEqual([["Group", "n", "Mean", "p"], ["A", "12", "3.14", "<0.001"], ["B", "10", "-", "0.200"]]);
    expect(node.content![0].content![0].type).toBe("tableHeader");
  });
  it("survive validation, and a forged source is refused", () => {
    const doc = { type: "doc", content: [linkedTableNode(source, { analysisId: A, tableIndex: 1 }, fmt)] };
    const clean = validateDoc(doc);
    expect(clean.content[0].attrs).toEqual({ linkedAnalysis: A, linkedTable: 1, linkedHash: expect.stringMatching(/^[0-9a-f]{8}$/) });
    expect(findLinkedTables(clean)).toEqual([{ index: 0, link: { analysisId: A, tableIndex: 1 } }]);
    expect(linkedAnalysisIds(clean)).toEqual([A]);
    const bad = structuredClone(doc); (bad.content[0].attrs as Record<string, unknown>).linkedAnalysis = "drop table";
    expect(() => validateDoc(bad)).toThrow(DocError);
    // Plain tables carry no attributes.
    const plain = validateDoc({ type: "doc", content: [{ type: "table", content: [] }] });
    expect(plain.content[0].attrs).toBeUndefined();
  });
  it("are reported when their analysis no longer exists", () => {
    const r = consistencyReport({ studyId: A, protocol: null, datasets: [], analyses: [], analysisIds: [], referenceIds: [], checklists: [], manuscripts: [{ id: "m1", title: "Paper", citedIds: [], linkedAnalysisIds: [A] }] });
    expect(r.find((f) => f.id === "ms-orphan-tables-m1")).toMatchObject({ severity: "issue", title: "\"Paper\" has 1 linked table whose analysis no longer exists" });
  });
});
