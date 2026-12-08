import { describe, expect, it } from "vitest";
import { formulaSafe, safeCsvField } from "../csv-safe";
import { toCsv } from "../builders/instruments";
import { checklistCsv, getChecklist } from "../checklists/data";
import { worksToCsv } from "../literature/convert";

describe("CSV downloads are safe to open in a spreadsheet", () => {
  it("neutralises formula-like text and keeps plain numbers as numbers", () => {
    for (const bad of ["=HYPERLINK(\"http://x\",\"click\")", "+cmd|' /C calc'!A0", "-2+3", "@SUM(A1)", "\tx", "\rx"]) expect(formulaSafe(bad).startsWith("'")).toBe(true);
    for (const ok of ["-2.5", "+3", "1e-4", "-0", "Cataract", "", "a=b"]) expect(formulaSafe(ok)).toBe(ok);
    expect(safeCsvField('=1+"a"')).toBe('"\'=1+""a"""');
  });
  it("applies to the shared CSV writer and so to every download built on it", () => {
    expect(toCsv(["a", "b"], [["=1+1", "-7"]])).toBe("a,b\n'=1+1,-7");
    expect(worksToCsv([{ id: "x", source: "crossref", type: "article-journal", title: "=IMPORTXML(\"http://evil\")", authors: [] }])).toContain("'=IMPORTXML");
  });
  it("applies to the reporting checklist export, where researchers type notes", () => {
    const k = getChecklist("strobe")!;
    const csv = checklistCsv(k, new Map([[k.items[0].key, { status: "reported", location: "=cmd()", note: "+1 page 3" }]]));
    expect(csv).toContain('"\'=cmd()"');
    expect(csv).toContain('"\'+1 page 3"');
  });
});
