// Regression (data audit, Dec 2026): the .xlsx import keeps blank rows (so row numbers line up), but does not skip blank rows above the header as the CSV import
// does. A sheet whose table starts on row 2 (a common layout) is read with an empty header: columns become V1, V2 and the real header
// becomes a data row, which also turns every numeric column into text.
import { describe, expect, it } from "vitest";
import { buildXlsx } from "@/lib/xlsx/write";
import { parseFile } from "@/lib/datastudio/parse";

describe("xlsx import with a blank first row", () => {
  it("uses the first non-empty row as the header, like the CSV import", async () => {
    const bytes = buildXlsx([{ name: "Data", rows: [[], ["id", "age"], [1, 30], [2, 41]] }]);
    const csv = new TextEncoder().encode("\nid,age\n1,30\n2,41\n");
    const fromCsv = (await parseFile(csv, "t.csv")).dataset;
    expect(fromCsv.variables.map((v) => v.name)).toEqual(["id", "age"]);
    const fromXlsx = (await parseFile(bytes, "t.xlsx")).dataset;
    expect(fromXlsx.variables.map((v) => v.name)).toEqual(["id", "age"]);
    expect(fromXlsx.variables[1].type).toBe("numeric");
  });
});
