import { describe, expect, it } from "vitest";
import { Packer } from "docx";
import { unzipSync, strFromU8 } from "fflate";
import { allColumns, cleanCells, cleanColumn, customColumns, designHint, evidenceRefFor, evidenceTableCsv, notesSummary } from "../model";
import { buildEvidenceDocx } from "../docx";

describe("evidence cells", () => {
  it("keeps known text columns only, trims them and drops empties", () => {
    expect(cleanCells({ design: "  Cohort ", findings: "", verdict: "x", notes: 3, outcome: "a\r\nb" })).toEqual({ design: "Cohort", outcome: "a\nb" });
    expect(cleanCells(null)).toEqual({});
    expect(cleanCells(["design"])).toEqual({});
    expect(cleanCells({ notes: "x".repeat(5000) }).notes).toHaveLength(4000);
  });
  it("offers PubMed's own publication type as a design hint, without the generic labels", () => {
    expect(designHint(["Journal Article", "Randomized Controlled Trial", "Research Support, Non-U.S. Gov't"])).toBe("Randomized Controlled Trial");
    expect(designHint(undefined)).toBe("");
  });
  it("summarises findings first for the writing panel", () => {
    expect(notesSummary({ design: "Cohort", findings: "Lower risk" })).toBe("Lower risk · Cohort");
    expect(notesSummary(undefined)).toBe("");
  });
});

describe("a project's own columns", () => {
  const own = customColumns([{ key: "c_abcd1234", label: "Response rate", help: null }, { key: "design", label: "x" }, null]);
  it("reads valid columns and puts them before Notes", () => {
    expect(own).toEqual([{ id: "c_abcd1234", label: "Response rate", help: "" }]);
    expect(allColumns(own).map((c) => c.id).slice(-2)).toEqual(["c_abcd1234", "notes"]);
  });
  it("keeps their notes when cells are cleaned", () => {
    expect(cleanCells({ c_abcd1234: " 82% ", c_BAD: "x", "c_abcd1234; drop": "x" })).toEqual({ c_abcd1234: "82%" });
  });
  it("refuses an empty or repeated name, but lets a column keep its own", () => {
    expect(cleanColumn("  ", "", allColumns(own)).ok).toBe(false);
    expect(cleanColumn("study  DESIGN", "", allColumns(own)).ok).toBe(false);
    expect(cleanColumn("Response rate", " a  b ", allColumns(own), "c_abcd1234")).toEqual({ ok: true, label: "Response rate", help: "a b" });
  });
  it("exports them to CSV and Word", async () => {
    const rows = [{ id: "e1", referenceId: "r1", order: 0, cells: { c_abcd1234: "82%" } as const, updatedAt: "" }];
    expect(evidenceTableCsv(rows, new Map(), allColumns(own))).toMatch(/Limitations,Response rate,Notes[\s\S]*82%/);
    const xml = strFromU8(unzipSync(new Uint8Array(await Packer.toBuffer(buildEvidenceDocx(rows, new Map(), "T", allColumns(own)))))["word/document.xml"]);
    expect(xml).toContain("Response rate"); expect(xml).toContain("82%");
  });
});

describe("evidence exports", () => {
  const ref = evidenceRefFor({ id: "r1", doi: "10.1038/s41433-020-0001-x", pmid: null, authors: ["Okello J", "Namata A", "Smith B"], title: "Cataract in Uganda", journal: "Eye", year: 2020, volume: null, issue: null, pages: null });
  const rows = [{ id: "e1", referenceId: "r1", order: 0, cells: { design: "Cross-sectional", findings: "Prevalence 12%\nHigher in men" }, updatedAt: "" }];
  it("labels the study and links the DOI", () => {
    expect(ref.label).toBe("Okello et al. 2020");
    expect(ref.link).toBe("https://doi.org/10.1038/s41433-020-0001-x");
  });
  it("writes CSV with every column", () => {
    const csv = evidenceTableCsv(rows, new Map([["r1", ref]]));
    expect(csv.split("\n")[0]).toMatch(/^Study,Title,Journal,Year,Link,Study design/);
    expect(csv).toContain("Okello et al. 2020");
  });
  it("builds a landscape Word table with the notes", async () => {
    const buf = await Packer.toBuffer(buildEvidenceDocx(rows, new Map([["r1", ref]]), "Evidence table"));
    const xml = strFromU8(unzipSync(new Uint8Array(buf))["word/document.xml"]);
    expect(xml).toContain('w:orient="landscape"');
    expect(xml).toContain("Higher in men");
    expect(xml).toContain("w:tblHeader");
  });
});
